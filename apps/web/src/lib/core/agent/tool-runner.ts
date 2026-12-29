import type { CodeSageEngine } from '../../ide/engine';
import { FILE_PAGE_CHARS, readKey, readPageKey } from '../../ide/file-page';
import { catTarget } from '../../ide/shell';
import { normalizeVfsPath } from '../../ide/vfs-path';
import { executeIdeTool, type ToolScope } from '../../ide/tools/executor';
import {
  MAX_FILE_READS_PER_PATH,
  loopEventName,
  loopRecoveryMessage,
  type LoopKind,
} from './loop-guard';
import { truncationRecoveryMessage } from './action-guard';
import { EXTERNAL_ACTION_TOOLS } from './step-requirements';
import {
  formatToolArgsForLog,
  isFileTooLargeError,
  isPlaceholderContent,
  validateToolCallBeforeExecution,
} from './tool-args';
import type { AgentStreamToolCall } from './tool-call-stream';
import { hasFreshFileRead, type AgentMessage } from './history';
import { isToolAllowed, type ProfilePolicy } from '../profiles';
import type { StepState } from './step-state';
import { notifyTool, type AgentToolCall, type AgentToolEvent } from './tool-events';

/** На задачу достаточно двух коммитов: коммит — в конце этапа, а не после файла. */
export const MAX_RUN_COMMITS = 2;

/**
 * Ключ чтения в `readPaths`: полное чтение — путь, фрагмент — путь со
 * страницей (`readPageKey` в `lib/ide/file-page.ts`). Иначе вторая страница
 * большого файла считалась бы повтором, а `start: 10` — тем же куском, что
 * `offset: 10`. Реэкспорт: по этому имени ключ ищут тесты и guard'ы.
 */
export { readKey };

/** Запись или патч файла сбрасывает все прочитанные страницы этого пути. */
export function forgetFileReads(readPaths: Set<string>, path: string): void {
  readPaths.delete(path);
  for (const key of [...readPaths]) {
    if (key.startsWith(`${path}#`)) readPaths.delete(key);
  }
}

/**
 * Сброс кэша `cat` для пути в любой форме записи: `catTarget` нормализует
 * путь до `/src/A.tsx`, а инструменты приходят как `src/A.tsx`.
 */
export function forgetCatPath(catPaths: Set<string>, path: string): void {
  catPaths.delete(path);
  catPaths.delete(normalizeVfsPath(path));
}

/** Подпись страницы чтения для сообщения модели: offset, строки, оглавление, символ. */
function readPageLabel(page: string): string {
  if (page === 'outline') return 'оглавление';
  if (page.startsWith('symbol:')) return `символ ${page.slice('symbol:'.length)}`;
  if (page.startsWith('L')) return `строки ${page.slice(1).replace('-', '–').replace(/-$/, '+')}`;
  return `offset ${page}`;
}

/** Файл, который показывает `cat`, если вызов — это `cat`; иначе null. */
function catPathOf(call: { name: string; args: Record<string, unknown> }): string | null {
  if (call.name !== 'run_terminal_command') return null;
  return catTarget(typeof call.args.command === 'string' ? call.args.command : '');
}

/**
 * Повторный `cat` того же файла: не «остановись», а смени тактику. Вывод `cat`
 * обрезан по `FILE_PAGE_CHARS`, поэтому второй такой вызов вернёт ровно тот же
 * текст; продолжение берётся постраничным `read_file`, а нужная строка —
 * `search_code`.
 */
function repeatedCatText(path: string, nextOffset: number = FILE_PAGE_CHARS): string {
  return (
    `loop_detected [tool_call_loop]: cat ${path} уже отдавал этот файл — повтор вернёт тот же обрезанный текст ` +
    `(вывод cat ограничен ${FILE_PAGE_CHARS} символами). Смени тактику: продолжение — read_file с path: ${path}, ` +
    `offset: ${nextOffset} и limit: ${FILE_PAGE_CHARS}; нужная строка — search_code. Не повторяй cat.`
  );
}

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
  const raw =
    call.rawArgs && call.rawArgs.trim()
      ? ` Прислано: ${formatToolArgsForLog(undefined, call.rawArgs, 400)}`
      : '';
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
  sessionId?: string,
): Promise<string> {
  if (!isToolAllowed(profile, call.name)) {
    return `Инструмент ${call.name} недоступен в контуре «${profile.title}». Доступны: ${profile.tools.join(', ')}.`;
  }

  return executeIdeTool(call.name, call.args, engine, scope, sessionId);
}

const READ_ONLY_TOOLS: ReadonlySet<string> = new Set([
  'read_file',
  'git_status',
  'git_log',
  'browser_snapshot',
  'search_code',
  'find_symbol',
  'get_dependency_graph',
  'get_call_graph',
  'get_impact_analysis',
  // Сборки GitHub только читает: параллельный вызов безопасен.
  'github_check_build',
]);

/**
 * Терминал в этой песочнице умеет и читать, и менять ФС. Параллелить можно
 * только заведомо читающие команды и проверки (lint/test/typecheck): они не
 * зависят от порядка и не конфликтуют с browser_snapshot.
 */
function isReadOnlyTerminalCommand(command: string): boolean {
  const trimmed = command.trim().toLowerCase();
  if (!trimmed) return false;
  const name = trimmed.split(/\s+/)[0];
  if (['pwd', 'ls', 'cat', 'echo', 'npm'].includes(name)) return true;
  return /^(?:npx\s+)?(?:tsc|eslint|vitest|jest|pytest|tsx\s+vitest)\b|^npm\s+(?:test|run\s+(?:lint|test|typecheck|check))\b/.test(
    trimmed,
  );
}

/** Вызов можно запускать одновременно с соседними независимыми вызовами. */
export function isParallelSafeToolCall(call: {
  name: string;
  args: Record<string, unknown>;
}): boolean {
  if (READ_ONLY_TOOLS.has(call.name)) return true;
  if (call.name === 'run_terminal_command') {
    return typeof call.args.command === 'string' && isReadOnlyTerminalCommand(call.args.command);
  }
  return false;
}

interface PreparedCall {
  call: AgentStreamToolCall;
  preflightError: string | null;
  denied: boolean;
}

interface CallOutcome {
  call: AgentStreamToolCall;
  path: string;
  result: string;
  callFailed: boolean;
  loopBlocked: boolean;
  oversizedLoop: boolean;
  denied: boolean;
  /** Инструмент реально исполнялся, а не вернул кэш/guard-сообщение. */
  executed: boolean;
  /** Чтение отдано из истории: файл не менялся с прошлого чтения. */
  readFromHistory: boolean;
}

interface CallContext {
  profile: ProfilePolicy;
  engine: CodeSageEngine;
  scope?: ToolScope;
  /** Проект: по нему `github_*` привязывает репозиторий для панели «Изменения». */
  sessionId?: string;
  state: StepState;
  readPaths: Set<string>;
  readCounts: Map<string, number>;
  /** Файлы, которые уже показывал `cat`: повтор даёт подсказку вместо текста. */
  catPaths: Set<string>;
  /** История раунда: в ней ищем уже прочитанную версию файла. */
  messages: readonly AgentMessage[];
  sequenceRepeated: boolean;
  announceLoop: (kind: LoopKind, detail?: string) => void;
}

/** Содержимое файла сейчас — для сверки с историей; сбой мока не роняет вызов. */
function currentFileContent(engine: CodeSageEngine, path: string): string {
  try {
    return typeof engine.readFileSync === 'function' ? engine.readFileSync(path) ?? '' : '';
  } catch {
    return '';
  }
}

/**
 * Исполняет один вызов без изменения общей истории и состояния: результат
 * применяется в исходном порядке после того, как завершится параллельная
 * группа. Так `messages` и `StepState` остаются детерминированными.
 */
async function runSingleCall(prepared: PreparedCall, ctx: CallContext): Promise<CallOutcome> {
  const { call, preflightError, denied } = prepared;
  const path = typeof call.args.path === 'string' ? call.args.path.trim() : '';
  // Страницы одного файла читаются независимо: ключ учитывает и offset, и
  // строки, и оглавление, и имя символа (`readPageKey`).
  const readPage = call.name === 'read_file' ? readPageKey(call.args) : '';
  const readTarget = readKey(path, readPage);
  const catPath = catPathOf(call);
  const base = {
    call,
    path,
    loopBlocked: false,
    oversizedLoop: false,
    denied: false,
    executed: false,
    readFromHistory: false,
  };

  if (denied) {
    return {
      ...base,
      denied: true,
      result: `Пользователь отклонил инструмент ${call.name}. Не вызывай его снова без явной просьбы.`,
      callFailed: false,
    };
  }

  let result: string;
  let callFailed = false;
  let loopBlocked = false;
  let oversizedLoop = false;
  let executed = false;
  let readFromHistory = false;

  if (preflightError) {
    result = preflightError;
    callFailed = true;

    if (ctx.sequenceRepeated && call.name !== 'read_file') {
      oversizedLoop = isFileTooLargeError(preflightError) || ctx.state.lastOversizedCall;
      result = oversizedLoop
        ? truncationRecoveryMessage()
        : loopErrorText('tool_call_loop', call.name);
      loopBlocked = true;
      ctx.announceLoop('tool_call_loop', call.name);
    }
  } else if (call.name === 'read_file' && path && ctx.readPaths.has(readTarget)) {
    // Повторное чтение уже прочитанного фрагмента: первый раз — подсказка, дальше
    // это уже петля чтения. Без счётчика модель бесконечно просила тот же файл:
    // заметка возвращалась, раунд стоил денег, а шаг не двигался.
    if (ctx.state.recordRepeatRead()) {
      result = loopErrorText('tool_call_loop', `read_file ${readTarget} уже прочитан`);
      callFailed = true;
      loopBlocked = true;
      ctx.announceLoop('tool_call_loop', path);
    } else {
      result = `[read_file ${path}${readPage ? ` (${readPageLabel(readPage)})` : ''}: эта часть файла уже прочитана в этом запуске, актуальное содержимое выше. Другой фрагмент — read_file с start/end, outline: true или symbol.]`;
    }
  } else if (
    call.name === 'read_file' &&
    path &&
    (ctx.readCounts.get(path) ?? 0) >= MAX_FILE_READS_PER_PATH
  ) {
    // Потолок чтений — тоже петля: без loopBlocked раннер не считал recovery и
    // модель могла читать один файл бесконечно.
    result = loopErrorText('file_read_ceiling', path);
    callFailed = true;
    loopBlocked = true;
    ctx.announceLoop('file_read_ceiling', path);
  } else if (
    call.name === 'read_file' &&
    path &&
    readPage === '' &&
    hasFreshFileRead(ctx.messages, path, currentFileContent(ctx.engine, path))
  ) {
    // Файл не менялся с прошлого чтения (возможно, в предыдущем запуске):
    // актуальная версия уже в истории, второй раз платить за те же токены незачем.
    if (ctx.state.recordRepeatRead()) {
      result = loopErrorText('tool_call_loop', `read_file ${path} уже в истории`);
      callFailed = true;
      loopBlocked = true;
      ctx.announceLoop('tool_call_loop', path);
    } else {
      result = `[read_file ${path}: файл не менялся, актуальная версия уже в истории выше. Не читай его повторно.]`;
      readFromHistory = true;
    }
  } else if (catPath && ctx.catPaths.has(catPath)) {
    // Тот же `cat` того же файла: вывод уже обрезан и лежит в истории —
    // вместо повторного текста даём смену тактики. Заблокированный вызов — не
    // действие: шаг по нему закрывать нельзя.
    result = repeatedCatText(catPath);
    callFailed = true;
    loopBlocked = true;
    ctx.announceLoop('tool_call_loop', catPath);
  } else if (call.name === 'git_commit' && ctx.state.commitCount >= MAX_RUN_COMMITS) {
    result = `Ошибка: достаточно ${MAX_RUN_COMMITS} коммитов на задачу — коммить в конце этапа, а не после каждого файла.`;
  } else if (call.name === 'start_preview' && ctx.state.previewIsCurrent()) {
    result =
      'Предпросмотр уже актуален: файлы не менялись с прошлой сборки. Не вызывай start_preview без новых правок.';
  } else if (call.name === 'browser_snapshot' && ctx.state.snapshotIsCurrent()) {
    result =
      'Снимок DOM уже актуален: файлы не менялись с прошлого снимка. Не вызывай browser_snapshot без новых правок.';
  } else if (ctx.sequenceRepeated && call.name !== 'read_file') {
    // У read_file свой лимит и дедупликация: после сжатия истории файл
    // можно перечитать один раз, это не петля.
    oversizedLoop = ctx.state.lastOversizedCall;
    result = oversizedLoop
      ? truncationRecoveryMessage()
      : catPath
        ? repeatedCatText(catPath)
        : loopErrorText('tool_call_loop', call.name);
    callFailed = true;
    loopBlocked = true;
    ctx.announceLoop('tool_call_loop', catPath ?? call.name);
  } else {
    result = await runTool(ctx.profile, call, ctx.engine, ctx.scope, ctx.sessionId);
    executed = true;
    callFailed = isToolFailure(result);

    if (call.name === 'create_file' && result.startsWith('Успех:')) {
      const written = path ? ctx.engine.readFileSync(path) : null;
      if (written !== null && isPlaceholderContent(written)) {
        result = `Ошибка: файл ${path} содержит заглушку вместо кода — шаг не выполнен. Напиши рабочий файл целиком.`;
        callFailed = true;
      }
    }
  }

  return { ...base, result, callFailed, loopBlocked, oversizedLoop, executed, readFromHistory };
}

export interface ToolBatchOptions {
  profile: ProfilePolicy;
  engine: CodeSageEngine;
  scope?: ToolScope;
  /** Проект: `github_*` привязывает к нему репозиторий (`github_links`). */
  sessionId?: string;
  state: StepState;
  readPaths: Set<string>;
  readCounts: Map<string, number>;
  /** Файлы, которые уже показывал `cat` за этот запуск (живёт вместе с readPaths). */
  catPaths?: Set<string>;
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
 * Исполняет один батч tool_calls: сначала подтверждения и проверки, затем
 * независимые читающие вызовы (read_file, git_status, browser_snapshot, lint/test
 * в терминале) идут параллельно, а изменяющие — строго по порядку. Результаты
 * применяются в исходном порядке вызовов, поэтому история и StepState
 * детерминированы. Решение о recovery после батча остаётся за циклом в runner.ts.
 */
export async function executeToolBatch({
  profile,
  engine,
  scope,
  sessionId,
  state,
  readPaths,
  readCounts,
  catPaths = new Set<string>(),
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

  const preparedCalls: PreparedCall[] = [];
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

    preparedCalls.push({ call, preflightError, denied: !approved });
  }

  const ctx: CallContext = {
    profile,
    engine,
    scope,
    sessionId,
    state,
    readPaths,
    readCounts,
    catPaths,
    messages,
    sequenceRepeated,
    announceLoop,
  };

  const applyOutcome = (outcome: CallOutcome) => {
    const { call, path, result, callFailed } = outcome;

    if (outcome.denied) {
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
      messages.push({ role: 'tool', tool_call_id: call.id, content: result });
      return;
    }

    if (outcome.loopBlocked) loopBlockedAny = true;
    if (outcome.oversizedLoop) oversizedLoopRecovery = true;

    if (outcome.executed) {
      if (call.name === 'read_file' && path && !callFailed) {
        batchReadPaths.push(readKey(path, readPageKey(call.args)));
        readCounts.set(path, (readCounts.get(path) ?? 0) + 1);
      }

      if (call.name === 'create_file' && result.startsWith('Успех:')) {
        if (path) {
          forgetFileReads(readPaths, path);
          forgetCatPath(catPaths, path);
        }
        state.recordProductiveMutation();
      }

      if (call.name === 'append_file' && result.startsWith('Успех:')) {
        if (path) {
          forgetFileReads(readPaths, path);
          forgetCatPath(catPaths, path);
        }
        state.recordProductiveMutation();
      }

      if (call.name === 'delete_file' && result.startsWith('Успех:')) {
        if (path) {
          forgetFileReads(readPaths, path);
          forgetCatPath(catPaths, path);
        }
        state.recordProductiveMutation();
      }

      if (call.name === 'run_terminal_command' && result.startsWith('Успех:')) {
        const command = typeof call.args.command === 'string' ? call.args.command : '';
        const shown = catTarget(command);
        if (shown) catPaths.add(shown);
        // Читающие команды (`cat`, `ls`, `pwd`, проверки) файлы не меняют:
        // иначе сброс readPaths после `cat` разрешал бы «перечитывать» то же
        // самое бесконечно, а catPaths обнулялся бы на каждом же вызове.
        if (!shown && !isReadOnlyTerminalCommand(command)) {
          readPaths.clear();
          catPaths.clear();
        }
        state.recordProductiveMutation();
      }

      if (call.name === 'git_commit' && result.startsWith('Успех:')) {
        state.recordCommit();
      }

      if (call.name === 'start_preview' && result.startsWith('Успех:')) {
        state.recordPreview();
      }

      if (call.name === 'browser_snapshot' && result.length > 0 && !result.startsWith('Ошибка')) {
        state.recordSnapshot();
      }
    }

    if (outcome.readFromHistory && path) {
      // Чтение из истории тоже считается прочитанным: иначе один и тот же
      // файл можно было бы «читать» бесконечно и потолок не сработал бы.
      batchReadPaths.push(path);
      readCounts.set(path, (readCounts.get(path) ?? 0) + 1);
    }

    if (outcome.executed && !callFailed) {
      // Инструмент отработал: его требование в шаге плана закрыто. Публикация в
      // GitHub и git_init не меняют файлы, но это продуктивное действие — иначе
      // шаг «выложи проект» закрывался бы текстом «готово» без репозитория.
      state.recordToolSuccess(call.name);
      if (EXTERNAL_ACTION_TOOLS.has(call.name)) state.recordProductiveAction();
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
  };

  let index = 0;
  while (index < preparedCalls.length) {
    if (signal?.aborted) {
      return { stopped: true, loopBlocked: loopBlockedAny, oversizedLoopRecovery };
    }

    const current = preparedCalls[index];
    if (!current.denied && isParallelSafeToolCall(current.call)) {
      const group: PreparedCall[] = [current];
      let next = index + 1;
      while (
        next < preparedCalls.length &&
        !preparedCalls[next].denied &&
        isParallelSafeToolCall(preparedCalls[next].call)
      ) {
        group.push(preparedCalls[next]);
        next += 1;
      }

      if (group.length > 1) {
        const outcomes = await Promise.all(group.map((item) => runSingleCall(item, ctx)));
        for (const outcome of outcomes) applyOutcome(outcome);
        index = next;
        continue;
      }
    }

    applyOutcome(await runSingleCall(current, ctx));
    index += 1;
  }

  state.lastOversizedCall = oversizedInRound;

  // В одном батче дубликаты чтений допустимы (их схлопнет история), а на
  // следующих раундах повторное чтение уже считается ошибкой.
  for (const path of batchReadPaths) readPaths.add(path);

  return { stopped: false, loopBlocked: loopBlockedAny, oversizedLoopRecovery };
}




