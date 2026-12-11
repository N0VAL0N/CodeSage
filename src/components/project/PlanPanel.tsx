"use client";

import type { PlanSource, PlanStep } from "@/lib/core/types";
import type { PlanUnitView } from "@/types/api";

const TYPE_LABELS: Record<NonNullable<PlanStep["type"]>, string> = {
  read: "чтение",
  debug: "отладка",
  refactor: "рефакторинг",
};

const CHECK_LABELS: Record<NonNullable<PlanStep["check"]>, string> = {
  manual: "закрывается разбором",
  tests: "закрывается тестами",
  preview: "закрывается предпросмотром",
};

const SOURCE_LABELS: Record<PlanSource, string> = {
  curriculum: "маршрут курса",
  llm: "план под задачу",
};

interface PlanPanelProps {
  step: PlanStep | null;
  progress: { current: number; total: number; done: number; xp: number };
  unit: PlanUnitView | null;
  source: PlanSource;
  attempts: number;
  hintLevel: number;
  hint: string | null;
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
  unit,
  source,
  attempts,
  hintLevel,
  hint,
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
        <div className="min-w-0">
          <h2 className="text-sm font-medium">План разбора</h2>
          <p className="mt-1 truncate text-[11px] text-muted-foreground">
            {unit ? `юнит ${unit.level} · ${unit.title}` : SOURCE_LABELS[source]}
            {progress.xp > 0 ? ` · ${progress.xp} XP за сессию` : ""}
          </p>
        </div>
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
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-background px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
              шаг {step.seq} · {TYPE_LABELS[step.type]}
            </span>
            {step.check ? (
              <span className="rounded-md bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground">
                {CHECK_LABELS[step.check]}
              </span>
            ) : null}
            {typeof step.xp === "number" ? (
              <span className="font-mono text-[10px] text-muted-foreground">+{step.xp} XP</span>
            ) : null}
          </div>
          <h3 className="mt-2 font-medium">{step.title}</h3>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{step.instruction}</p>

          <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
            {hintLevel > 0
              ? `попытка ${attempts} · подсказка ${hintLevel} из 5${hint ? `: ${hint.toLowerCase()}` : ""}`
              : "подсказок ещё не было — спроси наставника, начнём с класса проблемы"}
          </p>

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
          {progress.total > 0
            ? "Юнит закрыт. Нажми «обновить» — сервер выдаст следующий шаг маршрута."
            : "План не выдан. Нажми «обновить» — сервер соберёт первый шаг из маршрута."}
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
