"use client";

import Link from "next/link";

import { TOKEN_TOP_UP } from "@/lib/billing/catalog";
import {
  BUDGET_WARNING_SHARE,
  budgetShare,
  compactTokens,
  formatBudget,
  formatResetClock,
  isBudgetExhausted,
  isBudgetWarning,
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
 * Недельная квота токенов: шкала, остаток, мягкий порог 80% и докупка.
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
  const exhausted = isBudgetExhausted(budget);
  const warning = isBudgetWarning(budget);

  return (
    <div className={cn("rounded-2xl border border-border/60 px-3 py-2", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[11px] font-medium">Токены на неделю</p>
        <p className="font-mono text-[11px] text-muted-foreground">{formatBudget(budget)}</p>
      </div>

      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-300",
            exhausted ? "bg-destructive" : warning ? "bg-amber-500" : "bg-foreground",
          )}
          style={{ width: `${Math.round(share * 100)}%` }}
        />
      </div>

      <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
        {exhausted ? (
          <>
            Недельный лимит исчерпан.{" "}
            <Link href="/pricing#top-up" className="text-foreground underline underline-offset-4">
              Докупить +{compactTokens(TOKEN_TOP_UP.tokens)} за {TOKEN_TOP_UP.priceRub} ₽
            </Link>{" "}
            или{" "}
            <Link href="/pricing" className="text-foreground underline underline-offset-4">
              перейти на тариф выше
            </Link>
            . Сброс: {formatResetClock(budget.resetAt)}.
          </>
        ) : warning ? (
          <>
            Осталось {Math.round((1 - BUDGET_WARNING_SHARE) * 100)}% недельной квоты или меньше.{" "}
            <Link href="/pricing#top-up" className="text-foreground underline underline-offset-4">
              Докупить пакет
            </Link>{" "}
            или перейти на тариф выше. Сброс: {formatResetClock(budget.resetAt)}.
          </>
        ) : (
          <>
            {note ?? "Считаются только новые токены, попадания в кэш — нет."} Сброс:{" "}
            {formatResetClock(budget.resetAt)}.
          </>
        )}
      </p>
    </div>
  );
}
