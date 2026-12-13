import type { PlanDocument, PlanProgress } from '../plan/repository';
import { nextStepOf, planProgress } from '../plan/repository';
import type { PlanStep } from '../types';

/**
 * Представление общего плана агента для клиента.
 *
 * В KV лежит полный `PlanDocument`; в интерфейс уходит только то, что нужно
 * канвасу и формулировке текущего шага. Так клиент не зависит от версии
 * хранилища и не может случайно «дописать» план.
 */
export interface AgentPlanView {
  sessionId: string;
  steps: PlanStep[];
  /** Первый незакрытый шаг: именно он подмешивается к запросу агента. */
  currentStep: PlanStep | null;
  progress: PlanProgress;
  updatedAt: number;
}

export function agentPlanView(doc: PlanDocument): AgentPlanView {
  return {
    sessionId: doc.sessionId,
    steps: doc.steps,
    currentStep: nextStepOf(doc),
    progress: planProgress(doc),
    updatedAt: doc.updatedAt,
  };
}

/** Текущий шаг без остального плана — для `runAgent({ planStep })`. */
export function currentPlanStep(view: AgentPlanView | null): PlanStep | null {
  return view?.currentStep ?? null;
}
