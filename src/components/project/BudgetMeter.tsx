"use client";

import {
  budgetShare,
  formatBudget,
  formatResetClock,
  type BudgetState,
} from "@/lib/core/agent/budget";
import { cn } from "@/lib/utils";

interface BudgetMeterProps {
  budget: BudgetState | null;
  /** Пояснение под шкалой: у агента и наставника квота одна, а текст разный. */
  note?: string;
  className?: string;
}

/**
 * Дневная квота токенов: шкала и остаток.
 *
 * `null` (сервер не смог прочитать бюджет) — не рисуем ничего: пустая шкала
 * читалась бы как «безлимит». Шкала появляется только после первого ответа
 * сервера, а время сброса печатается по часам, а не «через N часов»: иначе в
 * рендере понадобился бы `Date.now()`, и React справедливо назвал бы это
 * нечистой функцией.
 */
export function BudgetMeter({ budget, note, className }: BudgetMeterProps) {
  if (!budget) return null;

  const share = budgetShare(budget);
  const low = share >= 0.9;

  return (
    <div className={cn("rounded-2xl border border-border/60 px-3 py-2", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[11px] font-medium">Токены на сегодня</p>
        <p className="font-mono text-[11px] text-muted-foreground">{formatBudget(budget)}</p>
      </div>

      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-300",
            low ? "bg-destructive" : "bg-foreground",
          )}
          style={{ width: `${Math.round(share * 100)}%` }}
        />
      </div>

      <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
        {low ? "Квота почти кончилась. " : ""}
        {note ?? "Считаются только новые токены, попадания в кэш — нет."} Сброс в{" "}
        {formatResetClock(budget.resetAt)}.
      </p>
    </div>
  );
}
