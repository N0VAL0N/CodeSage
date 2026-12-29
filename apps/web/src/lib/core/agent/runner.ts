import type { CodePatch, ContextPayload } from '../types';
import type { CodeSageEngine } from '../../ide/engine';
import type { ToolScope } from '../../ide/tools/executor';
import { checkAssignmentFileAccess } from '../../classes/assignment-logic';
import type { ProjectRuleFile } from './project-rules';
import { parseAIResponse } from '../diff/parser';
import { PatchStreamTracker } from '../diff/stream';
import {
  DEFAULT_PATCH_FILE,
  applyOnePatch,
  applyPatches,
  consumeLivePatches,
  type AgentPatchEvent,
  type AppliedPatch,
  type LivePatchApplication,
} from './patches';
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
  MAX_STREAM_INTERRUPTS,
  MAX_TRUNCATION_RETRIES,
  OVER_THINK_NOTE,
  looksLikePlanOnly,
  reasoningExceedsLimit,
  streamInterruptedError,
  streamInterruptedRecoveryMessage,
  truncationRecoveryMessage,
} from './action-guard';
import {
  loopEventName,
  loopRecoveryMessage,
  toolCallSignature,
  type LoopKind,
} from './loop-guard';
import { StepState } from './step-state';
import { PLAN_STEP_DONE_EVENT } from './plan-events';
import { executeToolBatch, forgetCatPath, forgetFileReads, loopErrorText } from './tool-runner';
import { buildFollowUpSuggestions, type FollowUpSuggestion } from './suggestions';
import {
  notifyTool,
  type AgentToolCall,
  type AgentToolEvent,
} from './tool-events';
import {
  buildActionReminder,
  buildFailureReminder,
  buildMissingToolsReminder,
  buildReadOnlyReminder,
  formatSubsteps,
  missingToolsErrorMessage,
  overviewStepLine,
  stepMessage,
  type AgentPlanStepContext,
} from './reminders';
import { missingStepTools, stepNeedsProductiveWork } from './step-requirements';

export type { AgentToolCall, AgentToolEvent } from './tool-events';
export type { AgentPatchEvent, AppliedPatch } from './patches';
export type { AgentPlanStepContext } from './reminders';
export { MAX_RUN_COMMITS } from './tool-runner';

/**
 * Граф зависимостей — первый контекст задачи. Больше 4 000 символов модели не
 * нужно: он всё равно читает конкретные файлы, а не весь граф целиком.
 */
export const MAX_GRAPH_CONTEXT_CHARS = 4_000;

/**
 * Что сказать модели, когда она вернула пустой ответ без вызова инструментов.
 * Отчёт стоит одного дешёвого запроса, но пользователь получает результат
 * вместо пустого экрана.
 */
const EMPTY_RESPONSE_NOTE =
  'Ты не вернул ни текста, ни вызова инструмента. Ответь текстом: что уже сделано и какой следующий шаг. Коротко.';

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
  /** Кнопки следующего шага: пользователь выбирает явно, что добавить. */
  suggestions?: FollowUpSuggestion[];
  /**
   * Сообщения хода, созданные этим запуском: вызовы инструментов, их
   * результаты и ответы модели. Клиент дописывает их в короткую память, чтобы
   * следующий запрос помнил, что агент уже прочитал и записал, а не начинал
   * проект заново. Служебные напоминания (recovery) сюда не входят.
   */
  produced?: AgentMessage[];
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
  /**
   * Правила проекта (`AGENTS.md`, `HARDCODE.md`, `.codesage/rules.md`).
   * Уходят на сервер: он вставляет их в динамическую часть контекста, поэтому
   * кэш-префикс не меняется.
   */
  projectRules?: ProjectRuleFile[];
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

interface FinishWithTextOptions {
  /** В SSE-режиме текст уже пришёл в onChunk по кускам: второй раз не дублируем. */
  emitText?: boolean;
  /** Патчи, уже применённые по мере потока: их не пишем повторно. */
  live?: readonly LivePatchApplication[];
  onPatch?: (event: AgentPatchEvent) => void;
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
  projectRules,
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
  // Файлы, которые уже показывал `cat`: повтор даёт смену тактики, а не тот же текст.
  const catPaths = new Set<string>();
  // Сколько раз читали каждый файл за запуск: отдельный потолок на случай
  // сброса readPaths после сжатия истории.
  const readCounts = new Map<string, number>();
  // Флаги шага, счётчики мутаций, коммитов, петель и повторов — в одном месте
  // (`step-state.ts`): у `runAgent` не осталось «размазанных» `let`.
  const state = new StepState();
  const notePatch = (event: AgentPatchEvent) => {
    if (event.ok) {
      forgetFileReads(readPaths, event.filePath);
      forgetCatPath(catPaths, event.filePath);
      state.recordPatchApplied();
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
  const observeReasoning = (reasoning: string | undefined): LoopKind | null =>
    state.observeReasoning(reasoning);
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
  // Диалог этого запуска для памяти клиента: только настоящие сообщения модели
  // и результаты инструментов, без служебных напоминаний.
  const produced: AgentMessage[] = [];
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

  const finalResult = (): AgentRunResult => {
    const touched = [
      ...new Set([
        ...collectedApplied.filter((item) => item.ok).map((item) => item.filePath),
        ...collectedPatches
          .map((patch) => patch.filePath)
          .filter((path): path is string => typeof path === 'string' && path.length > 0),
      ]),
    ];
    let contentSample = '';
    for (const path of touched.slice(0, 2)) {
      try {
        contentSample += `${engine.readFileSync(path) ?? ''}\n`;
      } catch {
        // Файл мог быть удалён или движок в тесте без чтения — подсказки от этого не зависят.
      }
    }

    const suggestions = buildFollowUpSuggestions({
      request: userMessage,
      response: texts.join('\n'),
      files: touched,
      contentSample: contentSample.slice(0, 12_000),
    });

    return {
      text: texts.filter((text) => text.length > 0).join('\n\n'),
      applied: [...collectedApplied],
      patches: [...collectedPatches],
      budget,
      usage,
      ...(reasonings.length > 0 ? { reasoning: reasonings.join('\n') } : {}),
      ...(completedPlanSteps.length > 0 ? { completedPlanSteps } : {}),
      ...(suggestions.length > 0 ? { suggestions } : {}),
      ...(produced.length > 0 ? { produced: [...produced] } : {}),
    };
  };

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
    produced.push({
      role: 'assistant',
      content: content || outcome.text,
      ...(reasoning ? { reasoning_content: reasoning } : {}),
    });
    collectedApplied.push(...outcome.applied);
    collectedPatches.push(...outcome.patches);
    if (outcome.applied.length > 0 || outcome.patches.length > 0) {
      state.markAction();
    }

    // «Готово» без выполненного действия шаг не закрывает: инструмент из
    // микро-плана не вызван или последний вызов упал с ошибкой. Это последняя
    // проверка перед закрытием шага — мимо неё отчёт «шаг выполнен» не пройдёт.
    const closingStep =
      autonomous && stepIndex < orderedSteps.length ? orderedSteps[stepIndex] : planStep;
    const stillMissing = missingStepTools(closingStep, state.succeededTools, {
      filePatched: state.mutationCount > 0,
    });
    if (stillMissing.length > 0) {
      texts.push(missingToolsErrorMessage(stillMissing));
      return { ...finalResult(), incompleteStep: true };
    }
    if (closingStep && state.lastToolFailed) {
      texts.push('Ошибка: последний вызов инструмента завершился ошибкой — шаг не выполнен.');
      return { ...finalResult(), incompleteStep: true };
    }

    if (autonomous && stepIndex < orderedSteps.length) {
      const step = orderedSteps[stepIndex];
      if (step.id) {
        completedPlanSteps.push({ id: step.id, result: outcome.text || null });
        // Канвас отмечает шаг сразу, а не после конца прогона: видно, какой
        // блок уже закрыт и какой выполняется сейчас.
        notifyTool(
          {
            kind: 'tool',
            name: PLAN_STEP_DONE_EVENT,
            detail: `шаг ${step.seq} из ${step.total} выполнен: «${step.title}»`,
            args: { stepId: step.id },
          },
          onTool,
          onChunk,
        );
      }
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
        state.resetStep();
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
    if (messages.length > COMPACT_TRIGGER) {
      readPaths.clear();
      catPaths.clear();
    }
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
      projectRules,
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
      catPaths.clear();
    }

    // Ответ оборван лимитом вывода: промежуточный JSON не исполняем. Просим
    // разбить большой вызов на части; второй обрыв подряд останавливает шаг.
    if (data.truncated) {
      const attempt = state.recordTruncation();
      const note = truncationRecoveryMessage();
      notifyTool(
        {
          kind: 'tool',
          name: 'output_truncated',
          detail: `Ответ оборван по лимиту вывода (попытка ${attempt} из ${MAX_TRUNCATION_RETRIES + 1}).`,
        },
        onTool,
        onChunk,
      );

      if (attempt > MAX_TRUNCATION_RETRIES) {
        texts.push(note);
        return { ...finalResult(), incompleteStep: true };
      }

      messages.push({ role: 'user', content: note });
      continue;
    }
    state.resetTruncation();

    // Поток закрылся без финального события `done`: текст мог дойти не целиком,
    // а вызовы инструментов — не дойти вовсе. Закрывать шаг по такому ответу
    // нельзя: просим проверить сделанное и продолжить с того же места.
    if (data.interrupted && !data.stopped && (data.toolCalls ?? []).length === 0) {
      const attempt = state.recordStreamInterrupt();
      notifyTool(
        {
          kind: 'tool',
          name: 'stream_interrupted',
          detail: `Поток ответа оборвался до конца (попытка ${attempt} из ${MAX_STREAM_INTERRUPTS + 1}).`,
        },
        onTool,
        onChunk,
      );

      if (attempt > MAX_STREAM_INTERRUPTS) {
        texts.push(streamInterruptedError());
        return { ...finalResult(), incompleteStep: true };
      }

      messages.push({ role: 'user', content: streamInterruptedRecoveryMessage() });
      continue;
    }

    // Петля в стриме: не закрываем шаг и не сохраняем зацикленный ответ —
    // просим модель сделать конкретный шаг. Это recovery, а не «стоп навсегда».
    // Вызовы зацикленного раунда не исполняем: поток оборван детектором, а
    // повтор того же вызова — это и есть петля, которую надо остановить.
    if (data.loopDetected) {
      const kind = data.loopDetected;
      announceLoop(kind, data.loopMessage);
      state.markLoopReasoning(roundReasoning);

      if (state.recordLoopRecovery()) {
        texts.push(loopErrorText(kind, 'recovery исчерпан'));
        return { ...finalResult(), incompleteStep: true };
      }

      messages.push({ role: 'user', content: loopRecoveryMessage(kind) });
      continue;
    }

    const reasoningLoop = observeReasoning(roundReasoning);
    if (reasoningLoop) {
      state.markLoopReasoning(roundReasoning);
      announceLoop(reasoningLoop);
    }

    if (data.type === 'text') {
      const content = data.content ?? '';
      const overthought = Boolean(data.reasoningLimitHit) || reasoningExceedsLimit(data.reasoning);
      const currentStep =
        autonomous && orderedSteps.length > 0
          ? orderedSteps[Math.min(stepIndex, orderedSteps.length - 1)]
          : planStep;
      // Шаг закрыт только когда названное в нём действие реально выполнено:
      // «готово» без github_push или create_file — это не выполненный шаг.
      const missingTools = missingStepTools(currentStep, state.succeededTools, {
        filePatched: state.mutationCount > 0,
      });
      const enoughAction =
        (stepNeedsProductiveWork(currentStep) ? state.hasProductiveAction : state.hasAction) &&
        missingTools.length === 0;
      const readOnlyOnly = state.hasAction && !enoughAction;
      const parsed = parseAIResponse(content);
      const hasPatch = parsed.patches.length > 0;

      // Застой/повтор рассуждения без результата: recovery вместо закрытия шага.
      if (reasoningLoop && !enoughAction && !hasPatch) {
        if (state.recordLoopRecovery()) {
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
        state.rememberReasoning(roundReasoning);
        messages.push({ role: 'user', content: loopRecoveryMessage(reasoningLoop) });
        continue;
      }

      // Модель оборвала рассуждение уже после действий: не теряем шаг из-за
      // пустого итога, но и не зовём её рассуждать дальше — фиксируем «шаг выполнен».
      if (data.reasoningLimitHit && enoughAction && !content.trim() && !state.lastToolFailed) {
        const finished = await completeText('Шаг выполнен.', false, roundLive, roundReasoning);
        if (finished) return finished;
        continue;
      }

      const guardActive =
        profile.fileAccess === 'edit' &&
        (Boolean(planStep) || (autonomous && orderedSteps.length > 0));
      const failureNeedsAction = state.lastToolFailed && profile.fileAccess === 'edit' && !hasPatch;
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
        if (state.actionRetries >= MAX_ACTION_RETRIES) {
          texts.push(
            failureNeedsAction
              ? 'Ошибка: последний вызов инструмента завершился ошибкой — шаг не выполнен. Исправь ошибку и повтори действие.'
              : missingTools.length > 0
                ? missingToolsErrorMessage(missingTools)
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
        state.incrementActionRetries();
        messages.push({
          role: 'user',
          content: failureNeedsAction
            ? buildFailureReminder(currentStep)
            : missingTools.length > 0
              ? buildMissingToolsReminder(currentStep, missingTools)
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
          projectRules,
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
    const sequenceRepeated = state.recordToolSignature(toolCallSignature(toolCalls));

    // Модель должна увидеть свой же вызов, иначе второй запрос будет невалидным.
    // reasoning_content возвращаем обратно: DeepSeek в thinking-режиме этого ждёт.
    const assistantCall: AgentMessage = {
      role: 'assistant',
      content: null,
      tool_calls: toolCalls.map((call) => ({
        id: call.id,
        type: 'function' as const,
        function: { name: call.name, arguments: JSON.stringify(call.args) },
      })),
      ...(roundReasoning ? { reasoning_content: roundReasoning } : {}),
    };
    messages.push(assistantCall);
    produced.push(assistantCall);
    const beforeBatch = messages.length;

    const batch = await executeToolBatch({
      profile,
      engine,
      scope,
      sessionId,
      state,
      readPaths,
      readCounts,
      catPaths,
      messages,
      toolCalls,
      sequenceRepeated,
      signal,
      approveTool,
      onTool,
      onChunk,
      announceLoop,
    });
    if (batch.stopped) return stoppedResult('', roundLive);
    // Результаты инструментов батча — в память хода: следующий запрос увидит,
    // что уже прочитано и записано, и не пойдёт читать проект заново.
    produced.push(...messages.slice(beforeBatch));
    const loopBlockedAny = batch.loopBlocked;
    const oversizedLoopRecovery = batch.oversizedLoopRecovery;

    // Recovery после повторов: не «стоп навсегда», а требование следующего шага.
    if (loopBlockedAny) {
      if (state.recordLoopRecovery()) {
        texts.push(oversizedLoopRecovery ? truncationRecoveryMessage() : loopErrorText('tool_call_loop'));
        return { ...finalResult(), incompleteStep: true };
      }
      state.rememberReasoning(roundReasoning, true);
      messages.push({
        role: 'user',
        content: oversizedLoopRecovery
          ? truncationRecoveryMessage()
          : loopRecoveryMessage('tool_call_loop'),
      });
    } else if (reasoningLoop) {
      if (state.recordLoopRecovery()) {
        texts.push(loopErrorText(reasoningLoop));
        return { ...finalResult(), incompleteStep: true };
      }
      state.rememberReasoning(roundReasoning);
      messages.push({ role: 'user', content: loopRecoveryMessage(reasoningLoop) });
    }

  }
}
