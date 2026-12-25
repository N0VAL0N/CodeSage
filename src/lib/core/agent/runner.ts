import type { CodePatch, ContextPayload } from '../types';
import type { CodeSageEngine } from '../../ide/engine';
import { executeIdeTool, type ToolScope } from '../../ide/tools/executor';
import { checkAssignmentFileAccess } from '../../classes/assignment-logic';
import { parseAIResponse } from '../diff/parser';
import { applyPatch } from '../diff/applier';
import { PatchStreamTracker, patchKey } from '../diff/stream';
import {
  COMPACT_TRIGGER,
  applyContextPolicy,
  buildCompacted,
  compactLocally,
  dedupeFileReads,
  splitForCompaction,
  type AgentMessage,
} from './history';
import {
  getProfile,
  isToolAllowed,
  resolveAutonomous,
  withAssignmentPolicy,
  type AssignmentPolicy,
  type ContourId,
  type ProfilePolicy,
} from '../profiles';
import { buildSystemMessages } from '../profiles/instruction';
import type { AgentChatResponse } from '../../../types/agent';
import type { BudgetState } from './budget';
import { requestAgent } from './request';
import {
  MAX_ACTION_RETRIES,
  OVER_THINK_NOTE,
  looksLikePlanOnly,
  reasoningExceedsLimit,
} from './action-guard';
import {
  LOOP_STAGNATION_TURNS,
  MAX_FILE_READS_PER_PATH,
  MAX_LOOP_RECOVERIES,
  detectStagnation,
  isReDerivedReasoning,
  loopEventName,
  loopRecoveryMessage,
  toolCallSignature,
  type LoopKind,
} from './loop-guard';
import {
  formatToolArgsForLog,
  isPlaceholderContent,
  validateToolCallBeforeExecution,
} from './tool-args';

/** Патч без указанного файла применяем к точке входа демо-проекта. */
const DEFAULT_PATCH_FILE = 'src/App.tsx';

/**
 * Граф зависимостей — первый контекст задачи. Больше 4 000 символов модели не
 * нужно: он всё равно читает конкретные файлы, а не весь граф целиком.
 */
export const MAX_GRAPH_CONTEXT_CHARS = 4_000;
/** На задачу достаточно двух коммитов: коммит — в конце этапа, а не после файла. */
export const MAX_RUN_COMMITS = 2;

/**
 * Что сказать модели, когда она вернула пустой ответ без вызова инструментов.
 * Отчёт стоит одного дешёвого запроса, но пользователь получает результат
 * вместо пустого экрана.
 */
const EMPTY_RESPONSE_NOTE =
  'Ты не вернул ни текста, ни вызова инструмента. Ответь текстом: что уже сделано и какой следующий шаг. Коротко.';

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
  /** Полные аргументы вызова: по логу видно, что именно прислала модель. */
  args?: Record<string, unknown>;
  /** Сырой JSON аргументов, если он не разобрался. */
  rawArgs?: string;
  /** Ошибка разбора аргументов (битый/неполный JSON). */
  argumentError?: string;
}

/** Вызов инструмента, который можно попросить подтвердить у пользователя. */
export interface AgentToolCall {
  name: string;
  args: Record<string, unknown>;
  rawArgs?: string;
  argumentError?: string;
}

/**
 * Событие по конкретному патчу: пришло из потока или из итогового разбора.
 * `applied: true` — патч уже записан в песочницу (живое изменение кода).
 */
export interface AgentPatchEvent {
  patch: CodePatch;
  filePath: string;
  applied: boolean;
  ok: boolean;
  error?: string;
}

interface LivePatchApplication {
  patch: CodePatch;
  outcome: AppliedPatch;
}

/** Текущий шаг общего плана, который подмешивается к формулировке задачи. */
export interface AgentPlanStepContext {
  /** Идентификатор шага в KV: по нему клиент закрывает шаг после автономного прогона. */
  id?: string;
  seq: number;
  total: number;
  title: string;
  instruction: string;
  /** Микро-план этапа: конкретные действия по порядку. */
  substeps?: string[];
  /** Тип этапа: для debug/refactor текст без реальной правки шаг не закрывает. */
  type?: 'read' | 'debug' | 'refactor';
}

/** Шаг общего плана, пройденный за один запуск агента. */
export interface CompletedPlanStep {
  id: string;
  result: string | null;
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
  /** Пользователь остановил поток: работа не считается ошибкой. */
  stopped?: boolean;
  /** Что удалось (или не удалось) применить в песочнице. */
  applied: AppliedPatch[];
  /**
   * Разобранные, но ещё не применённые патчи. Интерфейс показывает их
   * диффами с «Применить / Отклонить»; в режиме `apply` список совпадает с `applied`.
   */
  patches: CodePatch[];
  /**
   * Остаток недельной квоты после прогона: последний ответ сервера, в котором она
   * была. `undefined` — сервер не смог прочитать бюджет (KV недоступен).
   */
  budget?: BudgetState;
  /** Токены всех раундов прогона: шкала «токены и кэш» в чате агента. */
  usage?: AgentUsage;
  /** Накопленный reasoning всех раундов: его нужно вернуть в историю DeepSeek. */
  reasoning?: string;
  /** Автономный прогон: какие шаги общего плана пройдены и что получилось. */
  completedPlanSteps?: CompletedPlanStep[];
  /**
   * Модель описала план текстом и не вызвала инструменты даже после
   * напоминания. Шаг не закрыт: интерфейс не должен двигать общий план.
   */
  incompleteStep?: boolean;
}

export interface AgentRunnerOptions {
  engine: CodeSageEngine;
  payload: ContextPayload;
  userMessage: string;
  onChunk: (text: string) => void;
  /** Отмена текущего раунда: кнопка «Стоп» обрывает fetch и поток модели. */
  signal?: AbortSignal;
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
  /** Текущий шаг общего плана: задача формулируется как часть маршрута. */
  planStep?: AgentPlanStepContext;
  /**
   * Все оставшиеся шаги общего плана. В автономном режиме раннер проходит их
   * последовательно в одном запуске, без остановки на подтверждение между шагами.
   */
  planSteps?: AgentPlanStepContext[];
  /** Автономный режим: включается только у контура, где он объявлен. */
  autonomous?: boolean;
  /**
   * Промежуточные рассуждения/шаги: reasoning модели и текст раундов с
   * инструментами. Интерфейс показывает их свёрнутым блоком, не смешивая с
   * итоговым ответом.
   */
  onThinking?: (text: string) => void;
  /**
   * Шаги инструментов как события: интерфейс рисует их под ответом, а не
   * парсит строки журнала.
   */
  onTool?: (event: AgentToolEvent) => void;
  /** Живое изменение файла: патч применён по мере потока или предложен человеку. */
  onPatch?: (event: AgentPatchEvent) => void;
  /** Подтверждение инструмента: false — вызов отклонён пользователем. */
  approveTool?: (call: AgentToolCall) => Promise<boolean> | boolean;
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
  /**
   * Граф зависимостей проекта (из `engine.dependencyGraph()`). Уходит в первое
   * сообщение задачи вместе со скелетом: модель видит связи без повторных чтений.
   */
  projectGraph?: string;
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Микро-план одной строкой для промпта исполнителя. */
function formatSubsteps(step: AgentPlanStepContext): string {
  if (!step.substeps || step.substeps.length === 0) return '';
  return step.substeps.map((item, index) => `${index + 1}) ${item}`).join('; ');
}

function overviewStepLine(step: AgentPlanStepContext): string {
  const micro = formatSubsteps(step);
  return [
    `${step.seq}. ${step.title}: ${step.instruction}`,
    ...(micro ? [`   Микро-план: ${micro}`] : []),
  ].join('\n');
}

function stepMessage(step: AgentPlanStepContext): string[] {
  const micro = formatSubsteps(step);
  return [
    `Общий план работы, шаг ${step.seq} из ${step.total}: «${step.title}».`,
    step.instruction,
    ...(micro ? [`Микро-план шага: ${micro}.`] : []),
  ];
}

/**
 * Напоминание после «рассказал, но не сделал». Модель видит и шаг, и его
 * микро-план: ей не нужно заново придумывать маршрут, нужно вызвать инструмент.
 */
function buildActionReminder(
  step: AgentPlanStepContext | undefined,
  overthought: boolean,
): string {
  const head = overthought
    ? `${OVER_THINK_NOTE}: рассуждение превысило лимит без вызова инструмента. Немедленно вызови инструмент для текущего шага.`
    : 'Ты описал план/намерение текстом, но не вызвал ни одного инструмента. Не отвечай текстом о том, что собираешься сделать; план → действие в том же ответе.';
  const micro = step ? formatSubsteps(step) : '';

  return [
    head,
    ...(step ? stepMessage(step) : []),
    ...(micro ? [`Микро-план: ${micro}.`] : []),
    'Сейчас же вызови инструмент (read_file, create_file, delete_file или верни SEARCH/REPLACE-патч). Не пересказывай общий план.',
  ].join('\n');
}

/** Этап просит изменить код: чтения недостаточно, нужна правка/удаление/проверка. */
function requiresProductiveAction(step: AgentPlanStepContext | undefined): boolean {
  return step?.type === 'debug' || step?.type === 'refactor';
}

function buildReadOnlyReminder(step: AgentPlanStepContext | undefined): string {
  const micro = step ? formatSubsteps(step) : '';

  return [
    'Ты прочитал файлы, но ещё ничего не изменил. Не отвечай текстом о том, что собираешься сделать; план → действие в том же ответе.',
    ...(step ? stepMessage(step) : []),
    ...(micro ? [`Микро-план: ${micro}.`] : []),
    'Сейчас же внеси правку: create_file, delete_file или верни SEARCH/REPLACE-патч для текущего шага. Не пересказывай общий план.',
  ].join('\n');
}

function buildFailureReminder(step: AgentPlanStepContext | undefined): string {
  const micro = step ? formatSubsteps(step) : '';

  return [
    'Последний вызов инструмента завершился ошибкой. Не отвечай «готово», пока ошибка не исправлена.',
    ...(step ? stepMessage(step) : []),
    ...(micro ? [`Микро-план: ${micro}.`] : []),
    'Повтори действие с корректными аргументами (path/content) или исправь причину ошибки. Не пересказывай общий план.',
  ].join('\n');
}

/**
 * Служебное событие идёт в структурный канал `onTool`; старые вызовы без него
 * получают прежнюю строку в `onChunk`. Так UI агента не смешивает шаги с
 * итоговым markdown-ответом, а обратная совместимость сохраняется.
 */
function notifyTool(
  event: AgentToolEvent,
  onTool: ((event: AgentToolEvent) => void) | undefined,
  onChunk: (text: string) => void,
): void {
  if (onTool) {
    onTool(event);
    return;
  }

  onChunk(
    event.kind === 'tool'
      ? `[${event.name}] ${event.detail}`
      : `[patch] ${event.name}: ${event.detail}`,
  );
}


/**
 * Подготовка истории к отправке. Порядок принципиален для кэша DeepSeek:
 * префикс (ведущие system-сообщения) не меняется никогда, поэтому сначала
 * дедупликация чтений файлов, и только потом сжатие хвоста.
 */
function prepareHistory(messages: AgentMessage[]): AgentMessage[] {
  const deduped = dedupeFileReads(messages);
  const compacted = deduped.length > COMPACT_TRIGGER ? compactLocally(deduped) : [...deduped];
  // ContextPolicy применяем последней: окно и max_chars не должны трогать
  // leading system-префикс и уже собранную сводку сжатия.
  return applyContextPolicy(compacted);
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
  const raw = call.rawArgs && call.rawArgs.trim() ? ` Прислано: ${formatToolArgsForLog(undefined, call.rawArgs, 400)}` : '';
  return `Ошибка: аргументы вызова ${call.name} пришли неполным или невалидным JSON (${call.argumentError ?? 'не удалось разобрать'}).${raw} Повтори вызов целиком с корректным JSON-объектом.`;
}

function loopErrorText(kind: LoopKind, detail?: string): string {
  return `${loopEventName(kind)} [${kind}]: ${loopRecoveryMessage(kind)}${detail ? ` (${detail})` : ''}`;
}

/** Применяет один патч к VFS песочницы и рассказывает об этом в лог. */
async function applyOnePatch(
  engine: CodeSageEngine,
  patch: CodePatch,
  onChunk: (text: string) => void,
  onTool?: (event: AgentToolEvent) => void,
  scope?: ToolScope,
): Promise<AppliedPatch> {
  const filePath = patch.filePath ?? DEFAULT_PATCH_FILE;

  // Режим задания: патч вне файлов задания не применяем и говорим почему.
  if (scope) {
    const verdict = checkAssignmentFileAccess(filePath, scope, 'write');
    if (!verdict.ok) {
      notifyTool({ kind: 'patch', name: filePath, detail: verdict.error }, onTool, onChunk);
      return { filePath, ok: false, error: verdict.error };
    }
  }

  const source = engine.readFileSync(filePath);

  if (source === null) {
    const error = `файл ${filePath} не найден в песочнице`;
    notifyTool({ kind: 'patch', name: filePath, detail: error }, onTool, onChunk);
    return { filePath, ok: false, error };
  }

  try {
    await engine.writeFile(filePath, applyPatch(source, patch));
    notifyTool({ kind: 'patch', name: filePath, detail: 'применён' }, onTool, onChunk);
    return { filePath, ok: true };
  } catch (error: unknown) {
    const message = toMessage(error);
    notifyTool({ kind: 'patch', name: filePath, detail: message }, onTool, onChunk);
    return { filePath, ok: false, error: message };
  }
}

/** Применяет патчи модели к VFS песочницы и рассказывает об этом в лог. */
async function applyPatches(
  engine: CodeSageEngine,
  patches: CodePatch[],
  onChunk: (text: string) => void,
  onTool?: (event: AgentToolEvent) => void,
  scope?: ToolScope,
  onPatch?: (event: AgentPatchEvent) => void,
): Promise<AppliedPatch[]> {
  const applied: AppliedPatch[] = [];

  for (const patch of patches) {
    const outcome = await applyOnePatch(engine, patch, onChunk, onTool, scope);
    onPatch?.({
      patch,
      filePath: outcome.filePath,
      applied: true,
      ok: outcome.ok,
      ...(outcome.error ? { error: outcome.error } : {}),
    });
    applied.push(outcome);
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

interface FinishWithTextOptions {
  /** В SSE-режиме текст уже пришёл в onChunk по кускам: второй раз не дублируем. */
  emitText?: boolean;
  /** Патчи, уже применённые по мере потока: их не пишем повторно. */
  live?: readonly LivePatchApplication[];
  onPatch?: (event: AgentPatchEvent) => void;
}

/** Сопоставляет потоковые патчи с итоговым разбором текста (по одному на блок). */
function consumeLivePatches(
  patches: readonly CodePatch[],
  live: readonly LivePatchApplication[],
): { remaining: CodePatch[]; matched: AppliedPatch[]; unmatched: LivePatchApplication[] } {
  const queues = new Map<string, LivePatchApplication[]>();
  for (const item of live) {
    const key = patchKey(item.patch, DEFAULT_PATCH_FILE);
    const queue = queues.get(key);
    if (queue) queue.push(item);
    else queues.set(key, [item]);
  }

  const remaining: CodePatch[] = [];
  const matched: AppliedPatch[] = [];

  for (const patch of patches) {
    const queue = queues.get(patchKey(patch, DEFAULT_PATCH_FILE));
    const entry = queue?.shift();
    if (entry) matched.push(entry.outcome);
    else remaining.push(patch);
  }

  const unmatched: LivePatchApplication[] = [];
  for (const queue of queues.values()) unmatched.push(...queue);

  return { remaining, matched, unmatched };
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
  extra: { budget?: BudgetState; usage?: AgentUsage } = {},
  onTool?: (event: AgentToolEvent) => void,
  scope?: ToolScope,
  options: FinishWithTextOptions = {},
): Promise<AgentRunResult> {
  const { emitText = true, live = [], onPatch } = options;
  const parsed = parseAIResponse(text);

  // В SSE-режиме текст уже пришёл в onChunk по кускам: второй раз не дублируем.
  // Наружу отдаём очищенный текст: SEARCH/REPLACE-блоки живут в диффах, а не в ответе.
  if (parsed.text && emitText) onChunk(parsed.text);

  // Правки вне задания отбрасываем до показа диффа: студент не должен случайно
  // применить патч к чужому файлу, даже если модель его придумала.
  const patches = scope
    ? parsed.patches.filter(
        (patch) => checkAssignmentFileAccess(patch.filePath ?? DEFAULT_PATCH_FILE, scope, 'write').ok,
      )
    : parsed.patches;

  if (parsed.patches.length > patches.length) {
    const skipped = parsed.patches.length - patches.length;
    notifyTool(
      {
        kind: 'patch',
        name: 'вне задания',
        detail: `${skipped} правок вне файлов задания отброшено`,
      },
      onTool,
      onChunk,
    );
  }

  if (patches.length === 0) {
    return {
      text: parsed.text,
      applied: live.map((item) => item.outcome),
      patches: live.map((item) => item.patch),
      ...extra,
    };
  }

  // Контур «с преподавателем»: патч — предложение студенту, а не готовое изменение.
  if (profile.fileAccess === 'suggest') {
    notifyTool(
      {
        kind: 'patch',
        name: profile.title,
        detail: `правки не применяются автоматически — примените их сами (${patches.length} шт.)`,
      },
      onTool,
      onChunk,
    );
    return { text: parsed.text, applied: [], patches, ...extra };
  }

  // Интерфейс воркспейса сам решает, когда писать патч в файл.
  if (patchMode === 'propose') {
    notifyTool(
      {
        kind: 'patch',
        name: 'предложение правок',
        detail: `предложено правок: ${patches.length} — примените их вручную`,
      },
      onTool,
      onChunk,
    );
    return { text: parsed.text, applied: [], patches, ...extra };
  }

  const consumed = consumeLivePatches(patches, live);
  const appliedNow = await applyPatches(engine, consumed.remaining, onChunk, onTool, scope, onPatch);
  const unmatchedPatches = consumed.unmatched.map((item) => item.patch);
  const unmatchedApplied = consumed.unmatched.map((item) => item.outcome);

  return {
    text: parsed.text,
    applied: [...consumed.matched, ...appliedNow, ...unmatchedApplied],
    patches: [...patches, ...unmatchedPatches],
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
  onThinking,
  onTool,
  onPatch,
  approveTool,
  planHash,
  planStep,
  planSteps,
  autonomous: requestedAutonomous,
  assignment,
  projectGraph,
  signal,
}: AgentRunnerOptions): Promise<AgentRunResult> {
  const baseProfile = getProfile(contour);
  const profile = assignment ? withAssignmentPolicy(baseProfile, assignment) : baseProfile;
  const scope: ToolScope | undefined = assignment
    ? { allowCreateFiles: assignment.allowCreateFiles, allowedPaths: assignment.allowedPaths }
    : undefined;
  // Автономность — свойство контура: в наставнике и задании флаг игнорируется.
  const autonomous = resolveAutonomous(profile, requestedAutonomous, Boolean(assignment));
  // Файлы, уже прочитанные в этом запуске: повторное чтение — баг, а не экономия.
  const readPaths = new Set<string>();
  // Сколько раз читали каждый файл за запуск: отдельный потолок на случай
  // сброса readPaths после сжатия истории.
  const readCounts = new Map<string, number>();
  // Последний tool_call завершился ошибкой: текстом шаг закрывать нельзя.
  let lastToolFailed = false;
  // Петли и застой: сколько recovery уже выдали и что думала модель.
  let loopRecoveries = 0;
  let reasoningHistory: string[] = [];
  let lastLoopReasoning = '';
  let previousToolSignature = '';
  let repeatedToolRounds = 0;
  // Сколько раз файлы менялись: по нему понимаем, нужен ли новый предпросмотр.
  let mutationCount = 0;
  let commitCount = 0;
  let previewCount = 0;
  let lastPreviewMutation = -1;
  let snapshotCount = 0;
  let lastSnapshotMutation = -1;
  // Действие в текущем шаге плана: без него текст не закрывает шаг.
  let stepHasAction = false;
  // Результативное действие (правка/удаление/проверка) — для debug/refactor.
  let stepHasProductiveAction = false;
  let actionRetries = 0;
  const notePatch = (event: AgentPatchEvent) => {
    if (event.ok) {
      readPaths.delete(event.filePath);
      mutationCount += 1;
      stepHasAction = true;
      stepHasProductiveAction = true;
      lastToolFailed = false;
    }
    onPatch?.(event);
  };

  const announceLoop = (kind: LoopKind, detail?: string) => {
    notifyTool(
      {
        kind: 'tool',
        name: loopEventName(kind),
        detail: loopErrorText(kind, detail),
      },
      onTool,
      onChunk,
    );
  };

  /**
   * Копит reasoning по ходам и ищет застой/повтор после детекта. Возвращает вид
   * петли, если модель повторяется; решение о recovery принимает цикл раундов.
   */
  const observeReasoning = (reasoning: string | undefined): LoopKind | null => {
    const clean = reasoning?.trim() ?? '';
    if (!clean) return null;

    const rederived = Boolean(lastLoopReasoning) && isReDerivedReasoning(lastLoopReasoning, clean);
    const stagnant = detectStagnation([...reasoningHistory, clean]);
    reasoningHistory = [...reasoningHistory, clean].slice(-LOOP_STAGNATION_TURNS * 2);
    if (rederived) return 're_derived_reasoning';
    if (stagnant) return 'stagnation';
    return null;
  };
  const orderedSteps: AgentPlanStepContext[] = autonomous
    ? planSteps && planSteps.length > 0
      ? planSteps
      : planStep
        ? [planStep]
        : []
    : [];
  let stepIndex = 0;
  const completedPlanSteps: CompletedPlanStep[] = [];
  const collectedApplied: AppliedPatch[] = [];
  const collectedPatches: CodePatch[] = [];
  const texts: string[] = [];
  const reasonings: string[] = [];
  // Живое применение: только когда контур разрешает правки и включён режим apply.
  const liveApply = patchMode === 'apply' && profile.fileAccess !== 'suggest';

  let messages: AgentMessage[] = [
    ...buildSystemMessages(payload.cachePrefix, profile, { autonomous }),
    ...history,
  ];

  if (userMessage) {
    const graphText = projectGraph?.trim() ?? '';
    const graphNote = graphText
      ? [
          'Граф зависимостей проекта — обязательный первый контекст. Не перечитывай файлы зря:',
          graphText.length > MAX_GRAPH_CONTEXT_CHARS
            ? `${graphText.slice(0, MAX_GRAPH_CONTEXT_CHARS)}\n… граф обрезан`
            : graphText,
        ].join('\n')
      : '';

    // Шаг общего плана — часть формулировки, а не системного префикса:
    // кэш-префикс остаётся байт-в-байт, даже когда план двигается.
    if (autonomous && orderedSteps.length > 0) {
      const first = orderedSteps[0];
      const firstMicro = formatSubsteps(first);
      const stepNote = [
        userMessage,
        ...(graphNote ? ['', graphNote] : []),
        '',
        'Общий план работы — выполни все шаги последовательно, внутри этапа иди по микро-плану, не останавливайся между ними:',
        ...orderedSteps.map(overviewStepLine),
        '',
        `Сначала прочитай файлы, нужные для общего плана (read_file одним батчем), затем сразу начинай шаг ${first.seq} из ${first.total}: «${first.title}».`,
        first.instruction,
        ...(firstMicro ? [`Микро-план шага ${first.seq}: ${firstMicro}.`] : []),
        'Не отвечай текстом о том, что собираешься сделать; план → действие в том же ответе: сразу вызывай инструмент. Выполни шаг полностью и сразу переходи к следующему. Не спрашивай подтверждения между шагами.',
      ].join('\n');

      messages.push({ role: 'user', content: stepNote });
    } else {
      const stepNote = planStep
        ? [
            userMessage,
            ...(graphNote ? ['', graphNote] : []),
            '',
            ...stepMessage(planStep),
            'Выполни этот шаг по микро-плану: читай файлы по необходимости и сразу вызывай инструменты; не отвечай текстом о том, что собираешься сделать. Если запрос пользователя ему противоречит — следуй запросу.',
          ].join('\n')
        : [userMessage, ...(graphNote ? ['', graphNote] : [])].join('\n');

      messages.push({ role: 'user', content: stepNote });
    }
  }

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

  const combineLive = (roundLive: readonly LivePatchApplication[]) => ({
    applied: [...collectedApplied, ...roundLive.map((item) => item.outcome)],
    patches: [...collectedPatches, ...roundLive.map((item) => item.patch)],
  });

  const finalResult = (): AgentRunResult => ({
    text: texts.filter((text) => text.length > 0).join('\n\n'),
    applied: [...collectedApplied],
    patches: [...collectedPatches],
    budget,
    usage,
    ...(reasonings.length > 0 ? { reasoning: reasonings.join('\n') } : {}),
    ...(completedPlanSteps.length > 0 ? { completedPlanSteps } : {}),
  });

  const stoppedResult = (
    text: string,
    roundLive: readonly LivePatchApplication[],
  ): AgentRunResult => ({
    text,
    ...combineLive(roundLive),
    budget,
    usage,
    ...(reasonings.length > 0 ? { reasoning: reasonings.join('\n') } : {}),
    stopped: true,
    ...(completedPlanSteps.length > 0 ? { completedPlanSteps } : {}),
  });

  /**
   * Завершает текстовый ответ шага. В автономном режиме, если остались шаги
   * плана, дописывает следующий шаг в историю и возвращает null — внешний цикл
   * сразу идёт в следующий раунд без участия пользователя.
   */
  const completeText = async (
    content: string,
    streamed: boolean,
    roundLive: LivePatchApplication[],
    reasoning?: string,
  ): Promise<AgentRunResult | null> => {
    const outcome = await finishWithText(
      content,
      profile,
      patchMode,
      engine,
      onChunk,
      { budget, usage },
      onTool,
      scope,
      { emitText: !streamed, live: roundLive, onPatch: notePatch },
    );

    texts.push(outcome.text);
    collectedApplied.push(...outcome.applied);
    collectedPatches.push(...outcome.patches);
    if (outcome.applied.length > 0 || outcome.patches.length > 0) {
      stepHasAction = true;
      stepHasProductiveAction = true;
      lastToolFailed = false;
    }

    if (autonomous && stepIndex < orderedSteps.length) {
      const step = orderedSteps[stepIndex];
      if (step.id) completedPlanSteps.push({ id: step.id, result: outcome.text || null });
      stepIndex += 1;

      if (stepIndex < orderedSteps.length) {
        const next = orderedSteps[stepIndex];
        const micro = formatSubsteps(next);
        messages.push({
          role: 'assistant',
          content: content || outcome.text,
          ...(reasoning ? { reasoning_content: reasoning } : {}),
        });
        messages.push({
          role: 'user',
          content: [
            `Продолжай автономно. Общий план работы, шаг ${next.seq} из ${next.total}: «${next.title}».`,
            next.instruction,
            ...(micro ? [`Микро-план шага: ${micro}.`] : []),
            'Прочитай нужные файлы и сразу действуй по микро-плану: не отвечай текстом о том, что собираешься сделать; сразу вызывай инструмент. Выполни шаг полностью и переходи к следующему. Не спрашивай подтверждения.',
          ].join('\n'),
        });
        stepHasAction = false;
        stepHasProductiveAction = false;
        lastToolFailed = false;
        actionRetries = 0;
        return null;
      }
    }

    return finalResult();
  };

  // Шагов больше не считаем: работа идёт, пока модель сама не ответит текстом
  // или пользователь не нажмёт «Стоп». Автономный режим дополнительно проходит
  // все шаги общего плана подряд. Стоимость стережёт недельная квота токенов.
  for (;;) {
    // После сжатия старые чтения выпадают из истории — их можно прочитать снова.
    if (messages.length > COMPACT_TRIGGER) readPaths.clear();
    messages = prepareHistory(messages);

    // Потоковый разбор: как только очередной SEARCH/REPLACE-блок закрылся,
    // применяем его в VFS и сразу отдаём интерфейсу событие для редактора.
    const tracker = new PatchStreamTracker();
    const roundLive: LivePatchApplication[] = [];
    let liveQueue = Promise.resolve();
    const handleText = (chunk: string) => {
      onChunk(chunk);
      if (!liveApply || !chunk) return;

      const fresh = tracker.push(chunk);
      if (fresh.length === 0) return;

      liveQueue = liveQueue.then(async () => {
        for (const patch of fresh) {
          if (signal?.aborted) break;
          if (
            scope &&
            !checkAssignmentFileAccess(patch.filePath ?? DEFAULT_PATCH_FILE, scope, 'write').ok
          ) {
            continue;
          }

          const outcome = await applyOnePatch(engine, patch, onChunk, onTool, scope);
          roundLive.push({ patch, outcome });
          notePatch({
            patch,
            filePath: outcome.filePath,
            applied: true,
            ok: outcome.ok,
            ...(outcome.error ? { error: outcome.error } : {}),
          });
        }
      });
    };

    const data = await requestAgent(messages, {
      sessionId,
      contour: profile.id,
      planHash,
      assignmentId: assignment?.id,
      autonomous,
      signal,
      // Живой текст: пользователь видит ответ до конца раунда.
      onText: handleText,
      onReasoning: onThinking,
    });
    await liveQueue;
    if (data.budget) budget = data.budget;
    collectUsage(data.usage);
    // JSON-фолбэк без SSE: reasoning приходит одним полем в ответе.
    if (data.reasoning && !data.streamed) onThinking?.(data.reasoning);
    const roundReasoning = data.reasoning ?? '';
    if (roundReasoning) reasonings.push(roundReasoning);

    // «Стоп» — не ошибка и не повод слать ещё один платный запрос.
    if (data.stopped) {
      return stoppedResult(data.content ?? '', roundLive);
    }

    // Сервер мог сжать старую часть истории своим LLM — подхватываем его факт.
    if (data.compacted) {
      const split = splitForCompaction(messages);
      if (split) messages = buildCompacted(split.head, data.compacted.summary, split.keep);
      readPaths.clear();
    }

    // Петля в стриме: не закрываем шаг и не сохраняем зацикленный ответ —
    // просим модель сделать конкретный шаг. Это recovery, а не «стоп навсегда».
    if (data.loopDetected && (data.toolCalls ?? []).length === 0) {
      const kind = data.loopDetected;
      announceLoop(kind, data.loopMessage);
      lastLoopReasoning = roundReasoning;
      loopRecoveries += 1;

      if (loopRecoveries > MAX_LOOP_RECOVERIES) {
        texts.push(loopErrorText(kind, 'recovery исчерпан'));
        return { ...finalResult(), incompleteStep: true };
      }

      messages.push({ role: 'user', content: loopRecoveryMessage(kind) });
      continue;
    }

    const reasoningLoop = data.loopDetected
      ? null
      : observeReasoning(roundReasoning);
    if (reasoningLoop) {
      lastLoopReasoning = roundReasoning;
      announceLoop(reasoningLoop);
    }

    if (data.type === 'text') {
      const content = data.content ?? '';
      const overthought = Boolean(data.reasoningLimitHit) || reasoningExceedsLimit(data.reasoning);
      const currentStep =
        autonomous && orderedSteps.length > 0
          ? orderedSteps[Math.min(stepIndex, orderedSteps.length - 1)]
          : planStep;
      const enoughAction = requiresProductiveAction(currentStep)
        ? stepHasProductiveAction
        : stepHasAction;
      const readOnlyOnly = stepHasAction && !enoughAction;
      const parsed = parseAIResponse(content);
      const hasPatch = parsed.patches.length > 0;

      // Застой/повтор рассуждения без результата: recovery вместо закрытия шага.
      if (reasoningLoop && !enoughAction && !hasPatch) {
        loopRecoveries += 1;
        if (loopRecoveries > MAX_LOOP_RECOVERIES) {
          texts.push(loopErrorText(reasoningLoop));
          return { ...finalResult(), incompleteStep: true };
        }
        if (content.trim()) {
          messages.push({
            role: 'assistant',
            content,
            ...(roundReasoning ? { reasoning_content: roundReasoning } : {}),
          });
        }
        reasoningHistory = roundReasoning ? [roundReasoning] : [];
        messages.push({ role: 'user', content: loopRecoveryMessage(reasoningLoop) });
        continue;
      }

      // Модель оборвала рассуждение уже после действий: не теряем шаг из-за
      // пустого итога, но и не зовём её рассуждать дальше — фиксируем «шаг выполнен».
      if (data.reasoningLimitHit && enoughAction && !content.trim() && !lastToolFailed) {
        const finished = await completeText('Шаг выполнен.', false, roundLive, roundReasoning);
        if (finished) return finished;
        continue;
      }

      const guardActive =
        profile.fileAccess === 'edit' &&
        (Boolean(planStep) || (autonomous && orderedSteps.length > 0));
      const failureNeedsAction = lastToolFailed && profile.fileAccess === 'edit' && !hasPatch;
      const needsAction =
        failureNeedsAction ||
        (guardActive &&
          !enoughAction &&
          !hasPatch &&
          (overthought ||
            readOnlyOnly ||
            (autonomous && orderedSteps.length > 0) ||
            looksLikePlanOnly(content)));

      if (needsAction) {
        if (actionRetries >= MAX_ACTION_RETRIES) {
          texts.push(
            failureNeedsAction
              ? 'Ошибка: последний вызов инструмента завершился ошибкой — шаг не выполнен. Исправь ошибку и повтори действие.'
              : overthought
                ? `${OVER_THINK_NOTE}: рассуждение превысило лимит, инструмент для шага не вызван.`
                : readOnlyOnly
                  ? `${OVER_THINK_NOTE}: файлы прочитаны, но правок нет — шаг не выполнен.`
                  : `${OVER_THINK_NOTE}: не удалось перейти к действию — модель описала план текстом, но не вызвала инструменты. Повторите запрос.`,
          );
          return { ...finalResult(), incompleteStep: true };
        }

        if (content.trim()) {
          messages.push({
            role: 'assistant',
            content,
            ...(roundReasoning ? { reasoning_content: roundReasoning } : {}),
          });
        }
        actionRetries += 1;
        messages.push({
          role: 'user',
          content: failureNeedsAction
            ? buildFailureReminder(currentStep)
            : readOnlyOnly && !overthought
              ? buildReadOnlyReminder(currentStep)
              : buildActionReminder(currentStep, overthought),
        });
        continue;
      }

      const finished = await completeText(
        content,
        Boolean(data.streamed),
        roundLive,
        roundReasoning,
      );
      if (finished) return finished;
      continue;
    }

    const toolCalls = data.toolCalls ?? [];
    if (toolCalls.length === 0) {
      // Модель вернула «пустой» tool-ответ: один дешёвый отчёт без инструментов
      // лучше белого экрана и лучше нового круга, который снова ничего не вернёт.
      const report = await requestAgent(
        [...messages, { role: 'user', content: EMPTY_RESPONSE_NOTE }],
        {
          sessionId,
          contour: profile.id,
          final: true,
          planHash,
          assignmentId: assignment?.id,
          autonomous,
          signal,
          onText: onChunk,
          onReasoning: onThinking,
        },
      );

      if (report.budget) budget = report.budget;
      collectUsage(report.usage);

      if (report.stopped) {
        return stoppedResult(report.content ?? '', roundLive);
      }

      const finished = await completeText(report.content ?? '', Boolean(report.streamed), roundLive);
      if (finished) return finished;
      continue;
    }

    // Повтор одинаковой последовательности вызовов ловим по отпечатку
    // «имя + нормализованные аргументы».
    const signature = toolCallSignature(toolCalls);
    if (signature === previousToolSignature) repeatedToolRounds += 1;
    else {
      repeatedToolRounds = 0;
      previousToolSignature = signature;
    }
    const sequenceRepeated = repeatedToolRounds >= 1;

    // Модель должна увидеть свой же вызов, иначе второй запрос будет невалидным.
    // reasoning_content возвращаем обратно: DeepSeek в thinking-режиме этого ждёт.
    messages.push({
      role: 'assistant',
      content: null,
      tool_calls: toolCalls.map((call) => ({
        id: call.id,
        type: 'function' as const,
        function: { name: call.name, arguments: JSON.stringify(call.args) },
      })),
      ...(roundReasoning ? { reasoning_content: roundReasoning } : {}),
    });

    const batchReadPaths: string[] = [];
    let loopBlockedAny = false;

    for (const call of toolCalls) {
      // Неразрешённый контуром инструмент не спрашиваем у пользователя: движок
      // сам вернёт модели отказ. Подтверждение нужно только для валидных вызовов.
      const allowed = isToolAllowed(profile, call.name);
      const preflightError = !allowed
        ? null
        : call.argumentError
          ? malformedArgumentsError(call)
          : validateToolCallBeforeExecution(call.name, call.args);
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
        return stoppedResult('', roundLive);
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
        // говорим модели точный следующий шаг.
        result = preflightError;
        callFailed = true;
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
      } else if (call.name === 'git_commit' && commitCount >= MAX_RUN_COMMITS) {
        result = `Ошибка: достаточно ${MAX_RUN_COMMITS} коммитов на задачу — коммить в конце этапа, а не после каждого файла.`;
      } else if (
        call.name === 'start_preview' &&
        previewCount > 0 &&
        lastPreviewMutation === mutationCount
      ) {
        result = 'Предпросмотр уже актуален: файлы не менялись с прошлой сборки. Не вызывай start_preview без новых правок.';
      } else if (
        call.name === 'browser_snapshot' &&
        snapshotCount > 0 &&
        lastSnapshotMutation === mutationCount
      ) {
        result = 'Снимок DOM уже актуален: файлы не менялись с прошлого снимка. Не вызывай browser_snapshot без новых правок.';
      } else if (sequenceRepeated && call.name !== 'read_file') {
        // У read_file свой лимит и дедупликация: после сжатия истории файл
        // можно перечитать один раз, это не петля.
        result = loopErrorText('tool_call_loop', call.name);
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
            mutationCount += 1;
            stepHasProductiveAction = true;
          }
        }

        if (call.name === 'delete_file' && result.startsWith('Успех:')) {
          if (path) readPaths.delete(path);
          mutationCount += 1;
          stepHasProductiveAction = true;
        }

        if (call.name === 'run_terminal_command' && result.startsWith('Успех:')) {
          readPaths.clear();
          mutationCount += 1;
          stepHasProductiveAction = true;
        }

        if (call.name === 'git_commit' && result.startsWith('Успех:')) {
          commitCount += 1;
          stepHasProductiveAction = true;
        }

        if (call.name === 'start_preview' && result.startsWith('Успех:')) {
          previewCount += 1;
          lastPreviewMutation = mutationCount;
          stepHasProductiveAction = true;
        }

        if (
          call.name === 'browser_snapshot' &&
          result.length > 0 &&
          !result.startsWith('Ошибка')
        ) {
          snapshotCount += 1;
          lastSnapshotMutation = mutationCount;
        }
      }

      if (callFailed) {
        lastToolFailed = true;
      } else {
        stepHasAction = true;
        lastToolFailed = false;
      }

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

    // Recovery после повторов: не «стоп навсегда», а требование следующего шага.
    if (loopBlockedAny) {
      loopRecoveries += 1;
      if (loopRecoveries > MAX_LOOP_RECOVERIES) {
        texts.push(loopErrorText('tool_call_loop'));
        return { ...finalResult(), incompleteStep: true };
      }
      reasoningHistory = roundReasoning ? [roundReasoning] : reasoningHistory;
      messages.push({ role: 'user', content: loopRecoveryMessage('tool_call_loop') });
    } else if (reasoningLoop) {
      loopRecoveries += 1;
      if (loopRecoveries > MAX_LOOP_RECOVERIES) {
        texts.push(loopErrorText(reasoningLoop));
        return { ...finalResult(), incompleteStep: true };
      }
      reasoningHistory = roundReasoning ? [roundReasoning] : [];
      messages.push({ role: 'user', content: loopRecoveryMessage(reasoningLoop) });
    }

    // В одном батче дубликаты чтений допустимы (их схлопнет история), а на
    // следующих раундах повторное чтение уже считается ошибкой.
    for (const path of batchReadPaths) readPaths.add(path);
  }
}
