"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { getLearningSnapshot } from "@/lib/client/progress";
import { readProjectEnvelope } from "@/lib/client/session-storage";
import { nextCurriculumStep } from "@/lib/core/plan/progress";
import type { PlanSource, PlanStep } from "@/lib/core/types";
import type { PlanNextResponse, PlanStepResponse, PlanUnitView } from "@/types/api";

export interface PlanCompletion {
  step: PlanStep | null;
  /** XP за закрытие; 0, если шаг уже был закрыт. */
  awardedXp: number;
}

/**
 * Тело запроса к плану: sessionId + конверт проекта (для восстановления
 * сессии на другом инстансе) + уже закрытые шаги.
 *
 * `unitId` берём из локального прогресса: если юнит закрыт целиком, сервер
 * выдаст следующий, а не будет возвращать закрытый план из KV.
 */
function planRequestBody(sessionId: string, doneSeqs: number[]) {
  const next = nextCurriculumStep(getLearningSnapshot());

  return {
    sessionId,
    project: readProjectEnvelope() ?? undefined,
    doneSeqs,
    unitId: next?.unit.id,
  };
}

async function requestNextStep(sessionId: string, doneSeqs: number[]): Promise<PlanNextResponse> {
  const response = await fetch("/api/plan/next", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(planRequestBody(sessionId, doneSeqs)),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `HTTP ${response.status}`);
  }

  return (await response.json()) as PlanNextResponse;
}

/**
 * План обучения поверх /api/plan/next. План живёт в KV на сервере, поэтому
 * переживает холодный старт; шаг закрывается через /api/plan/step идемпотентно.
 */
export function usePlan(sessionId: string | null) {
  const [step, setStep] = useState<PlanStep | null>(null);
  const [progress, setProgress] = useState({ current: 0, total: 0, done: 0, xp: 0 });
  const [unit, setUnit] = useState<PlanUnitView | null>(null);
  const [source, setSource] = useState<PlanSource>("curriculum");
  const [attempts, setAttempts] = useState(0);
  const [hintLevel, setHintLevel] = useState(0);
  const [hint, setHint] = useState<string | null>(null);
  const [completed, setCompleted] = useState<PlanStep[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Держим закрытые шаги ещё и в ref: их seq уходят в /api/plan/next,
  // чтобы прогресс восстановился, если серверный план пересоздан.
  const completedRef = useRef<PlanStep[]>([]);

  const applyPlan = useCallback((data: PlanNextResponse) => {
    setStep(data.nextStep);
    setProgress(data.progress);
    setUnit(data.unit);
    setSource(data.source);
    setAttempts(data.attempts);
    setHintLevel(data.hintLevel);
    setHint(data.hint);
  }, []);

  const refresh = useCallback(async () => {
    if (!sessionId) return;

    setIsLoading(true);
    setError(null);
    try {
      const data = await requestNextStep(sessionId, completedRef.current.map((item) => item.seq));
      applyPlan(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setIsLoading(false);
    }
  }, [applyPlan, sessionId]);

  // Первичная загрузка: состояние меняем только после await, без каскада рендеров.
  useEffect(() => {
    if (!sessionId) return;

    let cancelled = false;

    void (async () => {
      try {
        const data = await requestNextStep(sessionId, completedRef.current.map((item) => item.seq));
        if (cancelled) return;
        applyPlan(data);
      } catch (cause) {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applyPlan, sessionId]);

  const complete = useCallback(
    async (target: PlanStep, result?: string): Promise<PlanCompletion | null> => {
      if (!sessionId) return null;

      setIsLoading(true);
      setError(null);
      try {
        const response = await fetch("/api/plan/step", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId,
            stepId: target.id,
            status: "done",
            result: result ?? null,
            project: readProjectEnvelope() ?? undefined,
          }),
        });

        if (!response.ok) {
          const detail = await response.text().catch(() => "");
          throw new Error(detail || `HTTP ${response.status}`);
        }

        const data = (await response.json()) as PlanStepResponse;
        if (!data.steps) throw new Error("Сервер не вернул шаги плана");

        if (!completedRef.current.some((item) => item.id === target.id)) {
          completedRef.current = [...completedRef.current, target];
          setCompleted(completedRef.current);
        }

        setProgress(data.progress);
        setUnit(data.unit);

        return { step: data.step, awardedXp: data.awardedXp };
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [sessionId],
  );

  return {
    step,
    progress,
    unit,
    source,
    attempts,
    hintLevel,
    hint,
    completed,
    isLoading,
    error,
    refresh,
    complete,
  };
}
