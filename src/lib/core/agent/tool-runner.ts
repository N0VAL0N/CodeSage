import type { CodeSageEngine } from '../../ide/engine';
import { executeIdeTool, type ToolScope } from '../../ide/tools/executor';
import {
  MAX_FILE_READS_PER_PATH,
  loopEventName,
  loopRecoveryMessage,
  type LoopKind,
} from './loop-guard';
import { truncationRecoveryMessage } from './action-guard';
import {
  formatToolArgsForLog,
  isFileTooLargeError,
  isPlaceholderContent,
  validateToolCallBeforeExecution,
} from './tool-args';
import type { AgentStreamToolCall } from './tool-call-stream';
import type { AgentMessage } from './history';
import { isToolAllowed, type ProfilePolicy } from '../profiles';
import type { StepState } from './step-state';
import { notifyTool, type AgentToolCall, type AgentToolEvent } from './tool-events';

/** На задачу достаточно двух коммитов: коммит — в конце этапа, а не после файла. */
export const MAX_RUN_COMMITS = 2;

/**
 * Результат инструмента — ошибка исполнения, а не служебный отказ guard'а
 * (повторное чтение, лимит коммитов, уже актуальный предпросмотр). Только
 * настоящая ошибка не даёт закрыть шаг.
 */
function isToolFailure(result: string): boolean {
  return (
    result.startsWith('Ошибка') ||
    result.startsWith('Пользователь отклонил') ||
    (result.startsWith('Инструмент ') && result.includes('недоступен')) ||
    /^Файл .+ не найден\.$/.test(result)
  );
}

/** Машинный аргумент ошибки для модели: что именно пришло и что делать. */
function malformedArgumentsError(call: AgentToolCall): string {
  const raw = call.rawArgs && call.rawArgs.trim() ? ` Прислано: ${formatToolArgsForLog(undefined, call.rawArgs, 400)}` : '';
  return `Ошибка: аргументы вызова ${call.name} пришли неполным или невалидным JSON (${call.argumentError ?? 'не удалось разобрать'}).${raw} Повтори вызов целиком с корректным JSON-объектом.`;
}

export function loopErrorText(kind: LoopKind, detail?: string): string {
  return `${loopEventName(kind)} [${kind}]: ${loopRecoveryMessage(kind)}${detail ? ` (${detail})` : ''}`;
}

/**
 * Инструмент выполняем только если он разрешён контуром: список для модели
 * фильтрует сервер, но и здесь перепроверяем — ответ мог прийти из кэша, а
 * клиент мог быть подменён.
 */
async function runTool(
  profile: ProfilePolicy,
  call: { name: string; args: Record<string, unknown> },
  engine: CodeSageEngine,
  scope?: ToolScope,
): Promise<string> {
  if (!isToolAllowed(profile, call.name)) {
    return `Инструмент ${call.name} недоступен в контуре «${profile.title}». Доступны: ${profile.tools.join(', ')}.`;
  }

  return executeIdeTool(call.name, call.args, engine, scope);
}

export interface ToolBatchOptions {
  profile: ProfilePolicy;
  engine: CodeSageEngine;
  scope?: ToolScope;
  state: StepState;
  readPaths: Set<string>;
  readCounts: Map<string, number>;
  messages: AgentMessage[];
  toolCalls: AgentStreamToolCall[];
  /** Тот же набор вызовов пришёл повторно: блокируем петлю, кроме read_file. */
  sequenceRepeated: boolean;
  signal?: AbortSignal;
  approveTool?: (call: AgentToolCall) => Promise<boolean> | boolean;
  onTool?: (event: AgentToolEvent) => void;
  onChunk: (text: string) => void;
  announceLoop: (kind: LoopKind, detail?: string) => void;
}

export interface ToolBatchOutcome {
  /** Пользователь нажал «Стоп» во время подтверждения/исполнения батча. */
  stopped: boolean;
  /** Батч упёрся в повтор или лимит коммитов/чтений — нужен recovery. */
  loopBlocked: boolean;
  /** Повтор был именно слишком большим вызовом файла. */
  oversizedLoopRecovery: boolean;
}

/**
 * Исполняет один батч tool_calls: проверяет аргументы и разрешения, применяет
 * guard'ы (`readPaths`, лимит чтений/коммитов, актуальность preview/snapshot),
 * обновляет `StepState` и дописывает результаты в историю. Решение о recovery
 * после батча остаётся за циклом раундов в `runner.ts`.
 */
export async function executeToolBatch({
  profile,
  engine,
  scope,
  state,
  readPaths,
  readCounts,
  messages,
  toolCalls,
  sequenceRepeated,
  signal,
  approveTool,
  onTool,
  onChunk,
  announceLoop,
}: ToolBatchOptions): Promise<ToolBatchOutcome> {
  const batchReadPaths: string[] = [];
  let loopBlockedAny = false;
  let oversizedLoopRecovery = false;
  let oversizedInRound = false;

  for (const call of toolCalls) {
    // Неразрешённый контуром инструмент не спрашиваем у пользователя: движок
    // сам вернёт модели отказ. Подтверждение нужно только для валидных вызовов.
    const allowed = isToolAllowed(profile, call.name);
    const preflightError = !allowed
      ? null
      : call.argumentError
        ? malformedArgumentsError(call)
        : validateToolCallBeforeExecution(call.name, call.args);
    if (preflightError && isFileTooLargeError(preflightError)) oversizedInRound = true;
    const approved =
      allowed && !preflightError && approveTool
        ? await approveTool({
            name: call.name,
            args: call.args,
            ...(call.rawArgs ? { rawArgs: call.rawArgs } : {}),
            ...(call.argumentError ? { argumentError: call.argumentError } : {}),
          })
        : true;

    if (signal?.aborted) {
      return { stopped: true, loopBlocked: false, oversizedLoopRecovery: false };
    }

    if (!approved) {
      const denied = `Пользователь отклонил инструмент ${call.name}. Не вызывай его снова без явной просьбы.`;
      notifyTool(
        {
          kind: 'tool',
          name: call.name,
          detail: 'отклонён пользователем',
          args: call.args,
        },
        onTool,
        onChunk,
      );
      messages.push({ role: 'tool', tool_call_id: call.id, content: denied });
      continue;
    }

    const path = typeof call.args.path === 'string' ? call.args.path.trim() : '';
    let result: string;
    let callFailed = false;
    if (preflightError) {
      // Битый JSON, пустой path или отсутствие content: не исполняем и
      // говорим модели точный следующий шаг. Повтор того же большого вызова
      // получает отдельное сообщение «разбей на части», а не общий recovery.
      result = preflightError;
      callFailed = true;

      if (sequenceRepeated && call.name !== 'read_file') {
        oversizedLoopRecovery =
          isFileTooLargeError(preflightError) || state.lastOversizedCall;
        result = oversizedLoopRecovery
          ? truncationRecoveryMessage()
          : loopErrorText('tool_call_loop', call.name);
        loopBlockedAny = true;
        announceLoop('tool_call_loop', call.name);
      }
    } else if (call.name === 'read_file' && path && readPaths.has(path)) {
      // Повторное чтение уже прочитанного файла — лишние токены и раунд.
      result = `[read_file ${path}: файл уже прочитан в этом запуске, актуальное содержимое выше. Не читай его повторно.]`;
    } else if (
      call.name === 'read_file' &&
      path &&
      (readCounts.get(path) ?? 0) >= MAX_FILE_READS_PER_PATH
    ) {
      result = loopErrorText('file_read_ceiling', path);
      callFailed = true;
      announceLoop('file_read_ceiling', path);
    } else if (call.name === 'git_commit' && state.commitCount >= MAX_RUN_COMMITS) {
      result = `Ошибка: достаточно ${MAX_RUN_COMMITS} коммитов на задачу — коммить в конце этапа, а не после каждого файла.`;
    } else if (call.name === 'start_preview' && state.previewIsCurrent()) {
      result = 'Предпросмотр уже актуален: файлы не менялись с прошлой сборки. Не вызывай start_preview без новых правок.';
    } else if (call.name === 'browser_snapshot' && state.snapshotIsCurrent()) {
      result = 'Снимок DOM уже актуален: файлы не менялись с прошлого снимка. Не вызывай browser_snapshot без новых правок.';
    } else if (sequenceRepeated && call.name !== 'read_file') {
      // У read_file свой лимит и дедупликация: после сжатия истории файл
      // можно перечитать один раз, это не петля.
      oversizedLoopRecovery = state.lastOversizedCall;
      result = oversizedLoopRecovery
        ? truncationRecoveryMessage()
        : loopErrorText('tool_call_loop', call.name);
      callFailed = true;
      loopBlockedAny = true;
      announceLoop('tool_call_loop', call.name);
    } else {
      result = await runTool(profile, call, engine, scope);
      callFailed = isToolFailure(result);

      if (call.name === 'read_file' && path && !callFailed) {
        batchReadPaths.push(path);
        readCounts.set(path, (readCounts.get(path) ?? 0) + 1);
      }

      if (call.name === 'create_file' && result.startsWith('Успех:')) {
        const written = path ? engine.readFileSync(path) : null;
        if (written !== null && isPlaceholderContent(written)) {
          result = `Ошибка: файл ${path} содержит заглушку вместо кода — шаг не выполнен. Напиши рабочий файл целиком.`;
          callFailed = true;
        } else {
          if (path) readPaths.delete(path);
          state.recordProductiveMutation();
        }
      }

      if (call.name === 'append_file' && result.startsWith('Успех:')) {
        if (path) readPaths.delete(path);
        state.recordProductiveMutation();
      }

      if (call.name === 'delete_file' && result.startsWith('Успех:')) {
        if (path) readPaths.delete(path);
        state.recordProductiveMutation();
      }

      if (call.name === 'run_terminal_command' && result.startsWith('Успех:')) {
        readPaths.clear();
        state.recordProductiveMutation();
      }

      if (call.name === 'git_commit' && result.startsWith('Успех:')) {
        state.recordCommit();
      }

      if (call.name === 'start_preview' && result.startsWith('Успех:')) {
        state.recordPreview();
      }

      if (
        call.name === 'browser_snapshot' &&
        result.length > 0 &&
        !result.startsWith('Ошибка')
      ) {
        state.recordSnapshot();
      }
    }

    state.recordToolOutcome(callFailed);

    notifyTool(
      {
        kind: 'tool',
        name: call.name,
        detail: result,
        args: call.args,
        ...(call.rawArgs ? { rawArgs: call.rawArgs } : {}),
        ...(call.argumentError ? { argumentError: call.argumentError } : {}),
      },
      onTool,
      onChunk,
    );
    messages.push({ role: 'tool', tool_call_id: call.id, content: result });
  }

  state.lastOversizedCall = oversizedInRound;

  // В одном батче дубликаты чтений допустимы (их схлопнет история), а на
  // следующих раундах повторное чтение уже считается ошибкой.
  for (const path of batchReadPaths) readPaths.add(path);

  return { stopped: false, loopBlocked: loopBlockedAny, oversizedLoopRecovery };
}


