"use client";

import type { PatchView } from "@/lib/core/diff/view";
import { cn } from "@/lib/utils";

export type PatchStatus = "pending" | "applied" | "failed" | "rejected";

const STATUS_LABELS: Record<PatchStatus, string> = {
  pending: "не применён",
  applied: "применён в песочницу",
  failed: "не применился",
  rejected: "отклонён",
};

interface DiffCardProps {
  view: PatchView;
  status: PatchStatus;
  error?: string;
  disabled?: boolean;
  onApply: (view: PatchView) => void;
  onReject: (view: PatchView) => void;
}

/**
 * Инлайн-дифф правки, предложенной агентом. Решение — за человеком:
 * «Применить» пишет в виртуальную ФС, «Отклонить» оставляет файл как был.
 */
export function DiffCard({ view, status, error, disabled, onApply, onReject }: DiffCardProps) {
  return (
    <article className="overflow-hidden rounded-xl border border-border/60">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/40 px-3 py-2">
        <p className="min-w-0 truncate font-mono text-[11px]">{view.filePath}</p>
        <p className="font-mono text-[10px] text-muted-foreground">
          −{view.stats.removed} +{view.stats.added}
        </p>
      </header>

      <div className="max-h-56 overflow-auto py-1 font-mono text-[11px] leading-5">
        {view.removed.map((line, index) => (
          <p
            key={`removed-${index}`}
            className="whitespace-pre-wrap break-words bg-destructive/10 px-3 text-destructive"
          >
            <span aria-hidden className="mr-1 select-none opacity-60">
              −
            </span>
            {line.text.length > 0 ? line.text : " "}
          </p>
        ))}
        {view.added.map((line, index) => (
          <p
            key={`added-${index}`}
            className="whitespace-pre-wrap break-words bg-success/10 px-3 text-success"
          >
            <span aria-hidden className="mr-1 select-none opacity-60">
              +
            </span>
            {line.text.length > 0 ? line.text : " "}
          </p>
        ))}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-3 py-2">
        <p
          className={cn(
            "text-[11px] leading-5",
            status === "failed" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {STATUS_LABELS[status]}
          {error ? `: ${error}` : ""}
        </p>

        {status === "pending" ? (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onReject(view)}
              disabled={disabled}
              className="text-[11px] text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground disabled:opacity-50"
            >
              Отклонить
            </button>
            <button
              type="button"
              onClick={() => onApply(view)}
              disabled={disabled}
              className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground transition-opacity disabled:opacity-40"
            >
              Применить
            </button>
          </div>
        ) : null}
      </footer>
    </article>
  );
}
