"use client";

import { type ReactNode } from "react";

import { cn } from "@/lib/utils";

interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  /** Пока идёт ответ: отправка заблокирована, показывается «остановить». */
  streaming: boolean;
  onStop?: () => void;
  /** Отдельная блокировка (например, идёт другая операция). */
  disabled?: boolean;
  placeholder: string;
  /** Левая подпись под полем: шаг, попытка, контур. */
  footnote?: ReactNode;
  submitLabel?: string;
  streamingLabel?: string;
}

/**
 * Поле ввода, общее для наставника и агента: Enter отправляет,
 * Shift+Enter переносит строку. Во время стрима кнопка становится
 * «остановить» — поток можно прервать, не теряя уже полученный текст.
 */
export function ChatComposer({
  value,
  onChange,
  onSubmit,
  streaming,
  onStop,
  disabled = false,
  placeholder,
  footnote,
  submitLabel = "Отправить",
  streamingLabel = "стрим…",
}: ChatComposerProps) {
  const canSubmit = !disabled && !streaming && value.trim().length > 0;

  return (
    <div className="border-t border-border/60 p-3">
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (canSubmit) onSubmit();
          }
        }}
        rows={2}
        placeholder={placeholder}
        className="w-full resize-none rounded-xl border border-border/60 bg-background p-3 text-sm leading-6 outline-none focus-visible:border-ring"
      />
      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-[11px] leading-5 text-muted-foreground">{footnote}</p>
        <div className="flex items-center gap-2">
          {streaming && onStop ? (
            <button
              type="button"
              onClick={onStop}
              className="text-[11px] text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              остановить
            </button>
          ) : null}
          <button
            type="button"
            onClick={onSubmit}
            disabled={!canSubmit}
            className={cn(
              "rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity disabled:opacity-40",
            )}
          >
            {streaming ? streamingLabel : submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
