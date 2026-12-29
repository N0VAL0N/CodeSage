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
  /** Одна общая цель плана: её показывает канвас над маршрутом. */
  goal: string | null;
  steps: PlanStep[];
  /** Первый незакрытый шаг: именно он подмешивается к запросу агента. */
  currentStep: PlanStep | null;
  progress: PlanProgress;
  updatedAt: number;
}

export function agentPlanView(doc: PlanDocument): AgentPlanView {
  return {
    sessionId: doc.sessionId,
    goal: doc.goal ?? null,
    steps: doc.steps,
    currentStep: nextStepOf(doc),
    progress: planProgress(doc),
    updatedAt: doc.updatedAt,
  };
}

/**
 * Нормализация задачи для сравнения с целью плана: регистр и лишние пробелы не
 * должны превращать ту же задачу в новую — иначе повторный запрос того же
 * текста стоил бы новой генерации плана.
 */
export function normalizePlanTask(task: string): string {
  return task.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Та же ли это задача, что уже описана целью плана. */
export function samePlanTask(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  if (!left || !right) return false;
  return normalizePlanTask(left) === normalizePlanTask(right);
}
