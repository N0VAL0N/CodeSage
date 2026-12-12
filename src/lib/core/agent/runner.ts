import type { CodePatch, ContextPayload } from '../types';
import type { CodeSageEngine } from '../../ide/engine';
import { executeIdeTool, type ToolScope } from '../../ide/tools/executor';
import { checkAssignmentFileAccess } from '../../classes/assignment-logic';
import { parseAIResponse } from '../diff/parser';
import { applyPatch } from '../diff/applier';
import {
  COMPACT_TRIGGER,
  buildCompacted,
  compactLocally,
  dedupeFileReads,
  splitForCompaction,
  type AgentMessage,
} from './history';
import {
  getProfile,
  isToolAllowed,
  withAssignmentPolicy,
  type AssignmentPolicy,
  type ContourId,
  type ProfilePolicy,
} from '../profiles';
import { buildSystemMessages } from '../profiles/instruction';
import type { AgentChatResponse } from '../../../types/agent';
import type { BudgetState } from './budget';

/** Патч без указанного файла применяем к точке входа демо-проекта. */
const DEFAULT_PATCH_FILE = 'src/App.tsx';

/**
 * Что сказать модели, когда раунды кончились. Отчёт стоит одного дешёвого
 * запроса, но пользователь получает результат вместо пустого экрана.
 */
const EXHAUSTED_NOTE =
  'Лимит шагов исчерпан. Инструменты больше не вызывай и ответь текстом: что уже сделано, что осталось и какой следующий шаг. Коротко.';

export interface AppliedPatch {
  filePath: string;
  ok: boolean;
  error?: string;
}

/**
 * Шаг агента для интерфейса: один вызов инструмента или применённый патч.
 * Раньше это был текст в `onChunk`, и чат показывал «журнал строк»; теперь
 * событие — данные, поэтому его можно привязать к сообщению и к плану.
 */
export interface AgentToolEvent {
  kind: 'tool' | 'patch';
  name: string;
  detail: string;
}

/** Токены прогона в терминах интерфейса: сумма по всем раундам. */
export interface AgentUsage {
  promptTokens: number;
  completionTokens: number;
  cacheHitTokens: number;
  cacheMissTokens: number;
}

export interface AgentRunResult {
  /** Текст ответа без SEARCH/REPLACE-блоков. */
  text: string;
  /** Что удалось (или не удалось) применить в песочнице. */
  applied: AppliedPatch[];
  /**
   * Разобранные, но ещё не применённые патчи. Интерфейс показывает их
   * диффами с «Применить / Отклонить»; в режиме `apply` список совпадает с `applied`.
   */
  patches: CodePatch[];
  /**
   * true — раунды кончились раньше, чем агент закончил: текст ниже — отчёт
   * «что успел», а не готовая работа. Интерфейс обязан это сказать честно.
   */
  truncated?: boolean;
  /**
   * Остаток дневной квоты после прогона: последний ответ сервера, в котором она
   * была. `undefined` — сервер не смог прочитать бюджет (KV недоступен).
   */
  budget?: BudgetState;
  /** Токены всех раундов прогона: шкала «токены и кэш» в чате агента. */
  usage?: AgentUsage;
}

export interface AgentRunnerOptions {
  engine: CodeSageEngine;
  payload: ContextPayload;
  userMessage: string;
  onChunk: (text: string) => void;
  /** Краткосрочная память: вставляется после системной части, префикс кэша не трогаем. */
  history?: AgentMessage[];
  /** Идентификатор сессии: по нему сервер держит историю и факты в KV между запросами. */
  sessionId?: string;
  /** Контур: определяет промпт, набор инструментов и то, применяются ли патчи сразу. */
  contour?: ContourId;
  /**
   * Что делать с патчами: `apply` — писать в песочницу сразу (поведение по
   * умолчанию), `propose` — вернуть их вызывающему коду, чтобы человек нажал
   * «Применить». В контуре `fileAccess: 'suggest'` патчи всегда предлагаются.
   */
  patchMode?: 'apply' | 'propose';
  /** Ручное ограничение раундов; больше, чем разрешает контур, не бывает. */
  maxRounds?: number;
  /**
   * Шаги инструментов как события: интерфейс рисует их под ответом, а не
   * парсит строки журнала.
   */
  onTool?: (event: AgentToolEvent) => void;
  /**
   * Хеш плана сессии. Уходит на сервер вместе с запросом: он ничего не меняет
   * в промпте (кэш-префикс на месте), но сервер помнит, к какому плану
   * относится разговор, и не просит модель пересказывать план заново.
   */
  planHash?: string;
  /**
   * Режим задания: профиль сужается до файлов задания, `create_file` — только с
   * разрешения преподавателя, а сервер дополнительно проверяет оффтоп.
   */
  assignment?: AssignmentPolicy;
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}


async function requestAgent(
  history: AgentMessage[],
  options: { sessionId?: string; contour?: ContourId; final?: boolean; planHash?: string; assignmentId?: string },
): Promise<AgentChatResponse> {
  const response = await fetch('/api/agent/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      history,
      ...(options.sessionId ? { sessionId: options.sessionId } : {}),
      // Сервер выбирает по контуру промпт и список инструментов: клиент не решает это сам.
      ...(options.contour ? { contour: options.contour } : {}),
      // Отчёт после исчерпания раундов: сервер запрещает вызовы инструментов.
      ...(options.final ? { final: true } : {}),
      // Хеш плана — метаданные: в промпт не попадает и кэш не инвалидирует.
      ...(options.planHash ? { planHash: options.planHash } : {}),
      // Режим задания: сервер сам проверит членство и соберёт политику из БД.
      ...(options.assignmentId ? { assignmentId: options.assignmentId } : {}),
    }),
  });

  const data = (await response.json()) as AgentChatResponse & { error?: string };

  if (!response.ok) {
    throw new Error(data.error ?? `Ошибка сервера (HTTP ${response.status})`);
  }

  return data;
}

/**
 * Подготовка истории к отправке. Порядок принципиален для кэша DeepSeek:
 * префикс (ведущие system-сообщения) не меняется никогда, поэтому сначала
 * дедупликация чтений файлов, и только потом сжатие хвоста.
 */
function prepareHistory(messages: AgentMessage[]): AgentMessage[] {
  const deduped = dedupeFileReads(messages);
  if (deduped.length <= COMPACT_TRIGGER) return [...deduped];
  return compactLocally(deduped);
}

/** Применяет патчи модели к VFS песочницы и рассказывает об этом в лог. */
async function applyPatches(
  engine: CodeSageEngine,
  patches: CodePatch[],
  onChunk: (text: string) => void,
  onTool?: (event: AgentToolEvent) => void,
  scope?: ToolScope,
): Promise<AppliedPatch[]> {
  const applied: AppliedPatch[] = [];

  for (const patch of patches) {
    const filePath = patch.filePath ?? DEFAULT_PATCH_FILE;

    // Режим задания: патч вне файлов задания не применяем и говорим почему.
    if (scope) {
      const verdict = checkAssignmentFileAccess(filePath, scope, 'write');
      if (!verdict.ok) {
        applied.push({ filePath, ok: false, error: verdict.error });
        onChunk(`[patch] ${filePath}: ${verdict.error}`);
        onTool?.({ kind: 'patch', name: filePath, detail: verdict.error });
        continue;
      }
    }

    const source = engine.readFileSync(filePath);

    if (source === null) {
      const error = `файл ${filePath} не найден в песочнице`;
      applied.push({ filePath, ok: false, error });
      onChunk(`[patch] ${filePath}: ${error}`);
      onTool?.({ kind: 'patch', name: filePath, detail: error });
      continue;
    }

    try {
      await engine.writeFile(filePath, applyPatch(source, patch));
      applied.push({ filePath, ok: true });
      onChunk(`[patch] ${filePath}: применён`);
      onTool?.({ kind: 'patch', name: filePath, detail: 'применён' });
    } catch (error: unknown) {
      applied.push({ filePath, ok: false, error: toMessage(error) });
      onChunk(`[patch] ${filePath}: ${toMessage(error)}`);
      onTool?.({ kind: 'patch', name: filePath, detail: toMessage(error) });
    }
  }

  return applied;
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

/**
 * Финальный текст модели: патчи из него разбираем по тем же правилам, что и в
 * обычном раунде. Вынесено отдельно, потому что этот путь используют и обычный
 * ответ, и отчёт после исчерпания шагов.
 */
async function finishWithText(
  text: string,
  profile: ProfilePolicy,
  patchMode: 'apply' | 'propose',
  engine: CodeSageEngine,
  onChunk: (text: string) => void,
  extra: { truncated?: boolean; budget?: BudgetState; usage?: AgentUsage } = {},
  onTool?: (event: AgentToolEvent) => void,
  scope?: ToolScope,
): Promise<AgentRunResult> {
  if (text) onChunk(text);

  const parsed = parseAIResponse(text);
  // Правки вне задания отбрасываем до показа диффа: студент не должен случайно
  // применить патч к чужому файлу, даже если модель его придумала.
  const patches = scope
    ? parsed.patches.filter(
        (patch) => checkAssignmentFileAccess(patch.filePath ?? DEFAULT_PATCH_FILE, scope, 'write').ok,
      )
    : parsed.patches;

  if (parsed.patches.length > patches.length) {
    const skipped = parsed.patches.length - patches.length;
    onChunk(`[patch] ${skipped} правок вне задания отброшено`);
    onTool?.({
      kind: 'patch',
      name: 'вне задания',
      detail: `${skipped} правок вне файлов задания отброшено`,
    });
  }

  if (patches.length === 0) return { text, applied: [], patches: [], ...extra };

  // Контур «с преподавателем»: патч — предложение студенту, а не готовое изменение.
  if (profile.fileAccess === 'suggest') {
    onChunk(
      `[patch] ${profile.title}: правки не применяются автоматически — примените их сами (${patches.length} шт.)`,
    );
    onTool?.({
      kind: 'patch',
      name: profile.title,
      detail: `правки не применяются автоматически — примените их сами (${patches.length} шт.)`,
    });
    return { text, applied: [], patches, ...extra };
  }

  // Интерфейс воркспейса сам решает, когда писать патч в файл.
  if (patchMode === 'propose') {
    onChunk(`[patch] предложено правок: ${patches.length} — примените их вручную`);
    onTool?.({
      kind: 'patch',
      name: 'предложение правок',
      detail: `предложено правок: ${patches.length} — примените их вручную`,
    });
    return { text, applied: [], patches, ...extra };
  }

  return {
    text,
    applied: await applyPatches(engine, patches, onChunk, onTool, scope),
    patches,
    ...extra,
  };
}

export async function runAgent({
  engine,
  payload,
  userMessage,
  onChunk,
  history = [],
  sessionId,
  contour,
  patchMode = 'apply',
  maxRounds,
  onTool,
  planHash,
  assignment,
}: AgentRunnerOptions): Promise<AgentRunResult> {
  const baseProfile = getProfile(contour);
  const profile = assignment ? withAssignmentPolicy(baseProfile, assignment) : baseProfile;
  const scope: ToolScope | undefined = assignment
    ? { allowCreateFiles: assignment.allowCreateFiles, allowedPaths: assignment.allowedPaths }
    : undefined;
  const rounds = maxRounds ?? profile.limits.maxToolRounds;

  let messages: AgentMessage[] = [
    ...buildSystemMessages(payload.cachePrefix, profile),
    ...history,
  ];

  if (userMessage) messages.push({ role: 'user', content: userMessage });

  // Остаток квоты после каждого раунда: интерфейсу нужен последний известный.
  let budget: BudgetState | undefined;
  // Токены всех раундов: один и тот же ответ сервера нужен и шкале, и отчёту.
  let usage: AgentUsage | undefined;

  const collectUsage = (raw: AgentChatResponse['usage']) => {
    if (!raw) return;
    const next: AgentUsage = {
      promptTokens: raw.prompt_tokens,
      completionTokens: raw.completion_tokens,
      cacheHitTokens: raw.prompt_cache_hit_tokens,
      cacheMissTokens: raw.prompt_cache_miss_tokens,
    };

    usage = usage
      ? {
          promptTokens: usage.promptTokens + next.promptTokens,
          completionTokens: usage.completionTokens + next.completionTokens,
          cacheHitTokens: usage.cacheHitTokens + next.cacheHitTokens,
          cacheMissTokens: usage.cacheMissTokens + next.cacheMissTokens,
        }
      : next;
  };

  for (let round = 0; round < rounds; round += 1) {
    messages = prepareHistory(messages);

    const data = await requestAgent(messages, {
      sessionId,
      contour: profile.id,
      planHash,
      assignmentId: assignment?.id,
    });
    if (data.budget) budget = data.budget;
    collectUsage(data.usage);

    // Сервер мог сжать старую часть истории своим LLM — подхватываем его факт.
    if (data.compacted) {
      const split = splitForCompaction(messages);
      if (split) messages = buildCompacted(split.head, data.compacted.summary, split.keep);
    }

    if (data.type === 'text') {
      return finishWithText(
        data.content ?? '',
        profile,
        patchMode,
        engine,
        onChunk,
        { budget, usage },
        onTool,
        scope,
      );
    }

    const toolCalls = data.toolCalls ?? [];
    if (toolCalls.length === 0) return { text: '', applied: [], patches: [], budget, usage };

    // Модель должна увидеть свой же вызов, иначе второй запрос будет невалидным.
    messages.push({
      role: 'assistant',
      content: null,
      tool_calls: toolCalls.map((call) => ({
        id: call.id,
        type: 'function' as const,
        function: { name: call.name, arguments: JSON.stringify(call.args) },
      })),
    });

    for (const call of toolCalls) {
      const result = await runTool(profile, call, engine, scope);
      onChunk(`[${call.name}] ${result}`);
      onTool?.({ kind: 'tool', name: call.name, detail: result });
      messages.push({ role: 'tool', tool_call_id: call.id, content: result });
    }
  }

  // Раунды кончились, а текст модель так и не вернула. Раньше здесь бросалось
  // исключение — и вся работа (прочитанные файлы, созданные файлы) исчезала из
  // интерфейса. Теперь просим один короткий отчёт с выключенными инструментами.
  const report = await requestAgent(
    [...messages, { role: 'user', content: EXHAUSTED_NOTE }],
    { sessionId, contour: profile.id, final: true, planHash, assignmentId: assignment?.id },
  );

  const text = report.type === 'text' ? (report.content ?? '').trim() : '';
  if (report.budget) budget = report.budget;
  collectUsage(report.usage);

  if (!text) {
    const fallback = `Лимит шагов (${rounds}) исчерпан: агент не успел закончить и не смог отчитаться. Запустите задачу ещё раз, сузив формулировку.`;
    onChunk(fallback);
    return { text: fallback, applied: [], patches: [], truncated: true, budget, usage };
  }

  return finishWithText(
    text,
    profile,
    patchMode,
    engine,
    onChunk,
    { truncated: true, budget, usage },
    onTool,
    scope,
  );
}
