"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { readProjectEnvelope } from "@/lib/client/session-storage";
import type { PlanStep } from "@/lib/core/types";
import type { PlanNextResponse } from "@/types/api";

interface StepUpdateResponse {
  steps?: PlanStep[];
  error?: string;
}

/**
 * Тело запроса к плану: sessionId + конверт проекта (для восстановления сессии
 * на другом инстансе) + уже закрытые шаги, чтобы прогресс не потерялся.
 */
function planRequestBody(sessionId: string, doneSeqs: number[]) {
  return {
    sessionId,
    project: readProjectEnvelope() ?? undefined,
    doneSeqs,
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
 * План обучения поверх /api/plan/next.
 * Шаг закрывается через /api/plan/step — после этого план перезапрашивается.
 */
export function usePlan(sessionId: string | null) {
  const [step, setStep] = useState<PlanStep | null>(null);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [completed, setCompleted] = useState<PlanStep[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Держим закрытые шаги ещё и в ref: их seq уходят в /api/plan/next,
  // чтобы прогресс восстановился, если сервер пересоздал сессию.
  const completedRef = useRef<PlanStep[]>([]);

  const refresh = useCallback(async () => {
    if (!sessionId) return;

    setIsLoading(true);
    setError(null);
    try {
      const data = await requestNextStep(sessionId, completedRef.current.map((item) => item.seq));
      setStep(data.nextStep);
      setProgress(data.progress);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setIsLoading(false);
    }
  }, [sessionId]);

  // Первичная загрузка: состояние меняем только после await, без каскада рендеров.
  useEffect(() => {
    if (!sessionId) return;

    let cancelled = false;

    void (async () => {
      try {
        const data = await requestNextStep(sessionId, completedRef.current.map((item) => item.seq));
        if (cancelled) return;
        setStep(data.nextStep);
        setProgress(data.progress);
      } catch (cause) {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const complete = useCallback(
    async (target: PlanStep, result?: string) => {
      if (!sessionId) return;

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

        const data = (await response.json()) as StepUpdateResponse;
        if (!data.steps) throw new Error("Сервер не вернул шаги плана");
        completedRef.current = [...completedRef.current, target];
        setCompleted(completedRef.current);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setIsLoading(false);
      }

      await refresh();
    },
    [refresh, sessionId],
  );

  return { step, progress, completed, isLoading, error, refresh, complete };
}
