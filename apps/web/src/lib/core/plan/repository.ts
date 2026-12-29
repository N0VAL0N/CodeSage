import { randomUUID } from 'node:crypto';

import {
  DEFAULT_TRACK_ID,
  firstUnit,
  getTrack,
  getUnit,
  stepKey,
  type CurriculumUnit,
} from '@codesage/content/curriculum';
import { FREE_ATTEMPTS, HINT_LEVELS } from '@codesage/content/tutor/hints';
import type { PlanSource, PlanStep, StepCheck, StepStatus } from '../types';

/**
 * План сессии в KV.
 *
 * Почему репозиторий, а не SQLite: файл БД в serverless не переживает холодный
 * старт. Здесь только чистая логика и один интерфейс хранилища, поэтому
 * реализация (Redis в проде, Map в тестах) подменяется без правок роутов.
 *
 * Инварианты:
 * - маршрут детерминирован: один юнит — один и тот же набор шагов и id;
 * - закрытие идемпотентно по шагу: повторный `done` не начисляет XP;
 * - попытки на шаге ограничены, уровень подсказки — 1..5.
 */

const PLAN_KEY_PREFIX = 'plan:';
/**
 * Общий план агента хранится отдельно от учебного плана: у них разные экраны,
 * разные TTL-сценарии и один и тот же репозиторий. Новый префикс не даёт
 * `AgentPanel` перезаписать маршрут студента в `/plan`.
 */
export const AGENT_PLAN_KEY_PREFIX = 'agent-plan:';
/** Прогресс сессии живёт неделю: дальше это уже другой заход в продукт. */
export const PLAN_TTL_SEC = 7 * 24 * 60 * 60;
export const MAX_HINT_LEVEL = HINT_LEVELS.length;
/** Страховка от бесконечного цикла «спросил ещё раз». */
const MAX_ATTEMPTS = 20;
/** Шаг от модели не знает своего XP — даём среднюю цену. */
export const DEFAULT_STEP_XP = 10;

export interface PlanStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec?: number): Promise<void>;
  del(key: string): Promise<void>;
}

export interface PlanDocument {
  version: 1;
  sessionId: string;
  trackId: string;
  unitId: string | null;
  source: PlanSource;
  /** Общая цель плана: для агентского плана — задача пользователя. */
  goal?: string | null;
  steps: PlanStep[];
  updatedAt: number;
}

/** Минимум, который отдаёт генератор плана на LLM. */
export interface GeneratedPlanStep {
  seq: number;
  title: string;
  instruction: string;
  /** Микро-шаги этапа: что именно сделать по порядку. */
  substeps?: readonly string[];
  type: PlanStep['type'];
}

export interface StartPlanOptions {
  trackId?: string;
  unitId?: string | null;
  /** Общая цель плана (для канваса и формулировки задачи). */
  goal?: string | null;
}

export interface PlanProgress {
  current: number;
  total: number;
  done: number;
  xp: number;
}

export interface StepPatch {
  status?: StepStatus;
  result?: string | null;
  tokensUsed?: number;
}

export interface StepOutcome {
  doc: PlanDocument;
  step: PlanStep | null;
  /** Шаг уже был закрыт — XP второй раз не начисляем. */
  alreadyDone: boolean;
  awardedXp: number;
}

export interface AttemptOutcome {
  doc: PlanDocument;
  step: PlanStep | null;
  attempts: number;
  hintLevel: number;
  /** Попыток больше FREE_ATTEMPTS: наставник меняет формулировку или шаг. */
  exhausted: boolean;
  nextStepTitle: string | null;
}

export interface PlanRepository {
  getPlan(sessionId: string): Promise<PlanDocument | null>;
  startFromCurriculum(sessionId: string, options?: StartPlanOptions): Promise<PlanDocument>;
  startFromGenerated(
    sessionId: string,
    steps: readonly GeneratedPlanStep[],
    options?: StartPlanOptions,
  ): Promise<PlanDocument>;
  /**
   * Дописывает к существующему плану этапы новой задачи. Прежние шаги остаются
   * как история, нумерация продолжается — канвас снова получает текущий шаг.
   */
  appendGenerated(
    sessionId: string,
    steps: readonly GeneratedPlanStep[],
    options?: StartPlanOptions,
  ): Promise<PlanDocument | null>;
  applyDoneSeqs(sessionId: string, seqs: readonly number[]): Promise<PlanDocument | null>;
  updateStep(sessionId: string, stepId: string, patch: StepPatch): Promise<StepOutcome | null>;
  recordAttempt(sessionId: string, stepId: string): Promise<AttemptOutcome | null>;
  reset(sessionId: string): Promise<void>;
}

export function planKey(sessionId: string, prefix: string = PLAN_KEY_PREFIX): string {
  return `${prefix}${sessionId}`;
}

/** Ключ общего плана агента. */
export function agentPlanKey(sessionId: string): string {
  return planKey(sessionId, AGENT_PLAN_KEY_PREFIX);
}

/** Уровень подсказки растёт с попытками и упирается в 5 (готовое решение). */
export function hintLevelFor(attempts: number): number {
  if (attempts <= 0) return 0;
  return Math.min(attempts, MAX_HINT_LEVEL);
}

export function planStepsFromUnit(unit: CurriculumUnit, source: PlanSource = 'curriculum'): PlanStep[] {
  return [...unit.steps]
    .sort((a, b) => a.seq - b.seq)
    .map((step) => ({
      id: `cur:${unit.id}:${step.id}`,
      seq: step.seq,
      title: step.title,
      instruction: step.instruction,
      type: step.type,
      status: 'pending' as StepStatus,
      result: null,
      tokensUsed: 0,
      unitId: unit.id,
      key: stepKey(unit.id, step.id),
      source,
      check: step.check as StepCheck,
      xp: step.xp,
      attempts: 0,
      hintLevel: 0,
    }));
}

export function planStepsFromGenerated(steps: readonly GeneratedPlanStep[]): PlanStep[] {
  return steps
    .map((step, index) => ({ step, index }))
    .sort((a, b) => a.step.seq - b.step.seq || a.index - b.index)
    .map(({ step }, index) => ({
      id: randomUUID(),
      seq: index + 1,
      title: step.title,
      instruction: step.instruction,
      ...(step.substeps && step.substeps.length > 0 ? { substeps: [...step.substeps] } : {}),
      type: step.type,
      status: 'pending' as StepStatus,
      result: null,
      tokensUsed: 0,
      unitId: null,
      key: null,
      source: 'llm' as PlanSource,
      check: 'manual' as StepCheck,
      xp: DEFAULT_STEP_XP,
      attempts: 0,
      hintLevel: 0,
    }));
}

export function nextStepOf(doc: PlanDocument): PlanStep | null {
  return doc.steps.find((step) => step.status === 'pending' || step.status === 'active') ?? null;
}

/**
 * Все шаги плана закрыты. Для агентского плана это значит, что следующая задача
 * пользователя должна добавить в план новые этапы, а не переиспользовать старые.
 */
export function isPlanExhausted(doc: PlanDocument): boolean {
  return doc.steps.length > 0 && doc.steps.every((step) => step.status === 'done');
}

export function planProgress(doc: PlanDocument): PlanProgress {
  const total = doc.steps.length;
  const done = doc.steps.filter((step) => step.status === 'done').length;
  const xp = doc.steps.reduce(
    (sum, step) => (step.status === 'done' ? sum + (step.xp ?? DEFAULT_STEP_XP) : sum),
    0,
  );
  const current = nextStepOf(doc)?.seq ?? total;

  return { current, total, done, xp };
}

export interface PlanUnitView {
  id: string;
  title: string;
  level: number;
  totalSteps: number;
}

/** Описание юнита для UI: у плана от модели юнита нет. */
export function planUnitView(doc: PlanDocument): PlanUnitView | null {
  if (!doc.unitId) return null;

  const unit = getUnit(doc.unitId, doc.trackId);
  if (!unit) return null;

  return { id: unit.id, title: unit.title, level: unit.level, totalSteps: unit.steps.length };
}

/** Убирает расхождения после перезагрузки: клиент помнит закрытые seq. */
export function applyDone(doc: PlanDocument, seqs: readonly number[]): boolean {
  if (seqs.length === 0) return false;

  const wanted = new Set(seqs);
  let changed = false;

  for (const step of doc.steps) {
    if (step.status === 'done' || !wanted.has(step.seq)) continue;
    step.status = 'done';
    changed = true;
  }

  return changed;
}

function parseDocument(raw: string | null): PlanDocument | null {
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<PlanDocument>;
    if (parsed.version !== 1 || !Array.isArray(parsed.steps)) return null;
    if (typeof parsed.sessionId !== 'string') return null;

    return {
      version: 1,
      sessionId: parsed.sessionId,
      trackId: parsed.trackId ?? DEFAULT_TRACK_ID,
      unitId: parsed.unitId ?? null,
      source: parsed.source === 'llm' ? 'llm' : 'curriculum',
      goal: typeof parsed.goal === 'string' ? parsed.goal : null,
      steps: parsed.steps,
      updatedAt: parsed.updatedAt ?? 0,
    };
  } catch {
    // Битое значение в KV не должно ломать сессию: план пересоберётся заново.
    return null;
  }
}

export function createPlanRepository(
  storage: PlanStorage,
  now: () => number = Date.now,
  keyPrefix: string = PLAN_KEY_PREFIX,
): PlanRepository {
  async function save(doc: PlanDocument): Promise<PlanDocument> {
    doc.updatedAt = now();
    await storage.set(planKey(doc.sessionId, keyPrefix), JSON.stringify(doc), PLAN_TTL_SEC);
    return doc;
  }

  function buildDocument(
    sessionId: string,
    unitId: string | null,
    source: PlanSource,
    steps: PlanStep[],
    trackId: string,
    goal: string | null,
  ): PlanDocument {
    return {
      version: 1,
      sessionId,
      trackId,
      unitId,
      source,
      goal,
      steps,
      updatedAt: now(),
    };
  }

  async function getPlan(sessionId: string): Promise<PlanDocument | null> {
    return parseDocument(await storage.get(planKey(sessionId, keyPrefix)));
  }

  return {
    getPlan,

    async startFromCurriculum(sessionId, options = {}) {
      const trackId = options.trackId ?? DEFAULT_TRACK_ID;
      const unit =
        (options.unitId ? getUnit(options.unitId, trackId) : undefined) ?? firstUnit(trackId);
      const doc = buildDocument(
        sessionId,
        unit.id,
        'curriculum',
        planStepsFromUnit(unit),
        trackId,
        options.goal ?? unit.title,
      );

      return save(doc);
    },

    async startFromGenerated(sessionId, steps, options = {}) {
      const trackId = options.trackId ?? getTrack().id;
      const doc = buildDocument(
        sessionId,
        null,
        'llm',
        planStepsFromGenerated(steps),
        trackId,
        options.goal ?? null,
      );

      return save(doc);
    },

    async appendGenerated(sessionId, steps, options = {}) {
      const doc = await getPlan(sessionId);
      if (!doc) return null;

      const lastSeq = doc.steps.reduce((max, step) => Math.max(max, step.seq), 0);
      const appended = planStepsFromGenerated(steps).map((step, index) => ({
        ...step,
        seq: lastSeq + index + 1,
      }));
      doc.steps = [...doc.steps, ...appended];
      doc.source = 'llm';
      if (options.goal !== undefined) doc.goal = options.goal;

      return save(doc);
    },

    async applyDoneSeqs(sessionId, seqs) {
      const doc = await getPlan(sessionId);
      if (!doc) return null;
      if (!applyDone(doc, seqs)) return doc;

      return save(doc);
    },

    async updateStep(sessionId, stepId, patch) {
      const doc = await getPlan(sessionId);
      const step = doc?.steps.find((item) => item.id === stepId);
      if (!doc || !step) return null;

      const wasDone = step.status === 'done';

      if (patch.status) step.status = patch.status;
      if (patch.result !== undefined) step.result = patch.result;
      if (patch.tokensUsed) step.tokensUsed += patch.tokensUsed;

      const closedNow = step.status === 'done' && !wasDone;
      const awardedXp = closedNow ? (step.xp ?? DEFAULT_STEP_XP) : 0;
      await save(doc);

      return { doc, step, alreadyDone: !closedNow && step.status === 'done', awardedXp };
    },

    async recordAttempt(sessionId, stepId) {
      const doc = await getPlan(sessionId);
      if (!doc) return null;

      const index = doc.steps.findIndex((item) => item.id === stepId);
      const step = index >= 0 ? doc.steps[index] : null;
      if (!step) return null;

      const attempts = Math.min((step.attempts ?? 0) + 1, MAX_ATTEMPTS);
      step.attempts = attempts;
      step.hintLevel = hintLevelFor(attempts);
      if (step.status === 'pending') step.status = 'active';
      await save(doc);

      // «Шаг не зависает»: после лимита попыток наставник предлагает соседа.
      const neighbour =
        doc.steps.slice(index + 1).find((item) => item.status !== 'done') ??
        doc.steps.find((item) => item.status !== 'done' && item.id !== step.id) ??
        null;

      return {
        doc,
        step,
        attempts,
        hintLevel: step.hintLevel,
        exhausted: attempts > FREE_ATTEMPTS,
        nextStepTitle: neighbour?.title ?? null,
      };
    },

    async reset(sessionId) {
      await storage.del(planKey(sessionId, keyPrefix));
    },
  };
}

