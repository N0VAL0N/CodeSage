import { randomUUID } from 'node:crypto';

import type { PlanStep, StepStatus } from '../core/types';

/**
 * Запасной план-стор на чистом JS.
 * Нужен там, где нативный better-sqlite3 недоступен (serverless-сборка, чужой билд).
 * API повторяет подмножество PlanStore, чтобы роуты не знали разницы.
 */
export class MemoryPlanStore {
  private steps = new Map<string, PlanStep[]>();

  createStep(
    sessionId: string,
    seq: number,
    title: string,
    instruction: string,
    type: PlanStep['type'],
  ): PlanStep {
    const step: PlanStep = {
      id: randomUUID(),
      seq,
      title,
      instruction,
      type,
      status: 'pending',
      result: null,
      tokensUsed: 0,
    };

    const list = this.steps.get(sessionId) ?? [];
    list.push(step);
    this.steps.set(sessionId, list);

    return step;
  }

  getSteps(sessionId: string): PlanStep[] {
    return [...(this.steps.get(sessionId) ?? [])].sort((a, b) => a.seq - b.seq);
  }

  getStep(id: string): PlanStep | null {
    for (const list of this.steps.values()) {
      const found = list.find((step) => step.id === id);
      if (found) return found;
    }
    return null;
  }

  updateStep(
    id: string,
    status: StepStatus,
    result: string | null = null,
    tokensUsed: number = 0,
  ): void {
    for (const list of this.steps.values()) {
      const found = list.find((step) => step.id === id);
      if (!found) continue;
      found.status = status;
      found.result = result;
      found.tokensUsed += tokensUsed;
      return;
    }
  }

  clearSession(sessionId: string): void {
    this.steps.delete(sessionId);
  }

  close(): void {
    this.steps.clear();
  }
}
