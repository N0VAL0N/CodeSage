"use client";

import type { PlanStep } from "@/lib/core/types";

const TYPE_LABELS: Record<PlanStep["type"], string> = {
  read: "чтение",
  debug: "отладка",
  refactor: "рефакторинг",
};

interface PlanPanelProps {
  step: PlanStep | null;
  progress: { current: number; total: number };
  completed: PlanStep[];
  isLoading: boolean;
  error: string | null;
  onRefresh: () => void;
  onComplete: (step: PlanStep) => void;
  onAsk: (step: PlanStep) => void;
}

export function PlanPanel({
  step,
  progress,
  completed,
  isLoading,
  error,
  onRefresh,
  onComplete,
  onAsk,
}: PlanPanelProps) {
  return (
    <section className="rounded-2xl border border-border/60 p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium">План разбора</h2>
        <div className="flex items-center gap-3">
          <p className="font-mono text-xs text-muted-foreground">
            {progress.current} / {progress.total || "—"}
          </p>
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-50"
          >
            {isLoading ? "обновляю…" : "обновить"}
          </button>
        </div>
      </div>

      {error ? <p className="mt-3 text-xs leading-5 text-destructive">{error}</p> : null}

      {step ? (
        <div className="mt-4 rounded-xl border border-border/60 bg-muted/30 p-4">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-background px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
              шаг {step.seq} · {TYPE_LABELS[step.type]}
            </span>
          </div>
          <h3 className="mt-2 font-medium">{step.title}</h3>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{step.instruction}</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onAsk(step)}
              className="text-xs text-foreground underline underline-offset-4"
            >
              Спросить наставника по шагу
            </button>
            <button
              type="button"
              onClick={() => onComplete(step)}
              disabled={isLoading}
              className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-50"
            >
              Отметить выполненным
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-4 text-sm leading-6 text-muted-foreground">
          План не выдан. Нажми «обновить» — сервер соберёт первый шаг из скелета.
        </p>
      )}

      {completed.length > 0 ? (
        <div className="mt-4 border-t border-border/60 pt-3">
          <p className="text-xs text-muted-foreground">Закрыто</p>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            {completed.map((item) => (
              <li key={item.id} className="flex gap-2">
                <span className="font-mono text-[11px]">{String(item.seq).padStart(2, "0")}</span>
                <span className="line-through decoration-border">{item.title}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
