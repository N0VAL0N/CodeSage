"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { ChatMessage, MentorAttempt } from "@/hooks/use-mentor-chat";
import type { PlanStep } from "@/lib/core/types";
import { cn } from "@/lib/utils";

interface MentorChatProps {
  messages: ChatMessage[];
  isStreaming: boolean;
  error: string | null;
  step: PlanStep | null;
  attempt: MentorAttempt | null;
  onSend: (message: string, stepId?: string | null) => void;
  onStop: () => void;
}

const BASE_SUGGESTIONS = [
  "Опиши архитектуру этого проекта в двух абзацах.",
  "Где самое рискованное место? Не давай решение — задай наводящий вопрос.",
  "Какие части кода стоит прочитать в первую очередь?",
];

export function MentorChat({
  messages,
  isStreaming,
  error,
  step,
  attempt,
  onSend,
  onStop,
}: MentorChatProps) {
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [messages, isStreaming]);

  const submit = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isStreaming) return;
      onSend(trimmed, step?.id ?? null);
      setDraft("");
    },
    [isStreaming, onSend, step],
  );

  const suggestions = step ? [`Разберём шаг «${step.title}».`, ...BASE_SUGGESTIONS] : BASE_SUGGESTIONS;

  return (
    <section className="flex min-h-[30rem] flex-1 flex-col rounded-2xl border border-border/60">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
        <h2 className="text-sm font-medium">Наставник</h2>
        {isStreaming ? (
          <button
            type="button"
            onClick={onStop}
            className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            остановить
          </button>
        ) : (
          <p className="text-[11px] text-muted-foreground">сократический режим</p>
        )}
      </div>

      <div ref={scrollRef} className="flex-1 space-y-4 overflow-auto px-4 py-4">
        {messages.length === 0 ? (
          <div className="space-y-3">
            <p className="text-sm leading-6 text-muted-foreground">
              Скелет загружен. Спроси про структуру — наставник не пишет код за тебя, он задаёт
              вопросы по твоему проекту.
            </p>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => submit(suggestion)}
                  className="rounded-full border border-border/60 px-3 py-1 text-left text-[11px] leading-5 text-muted-foreground transition-colors hover:border-border hover:text-foreground"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {messages.map((message) => (
          <div
            key={message.id}
            className={cn(
              "flex flex-col gap-1",
              message.role === "user" ? "items-end" : "items-start",
            )}
          >
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {message.role === "user" ? "ты" : "CodeSage"}
            </p>
            <div
              className={cn(
                "max-w-[92%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm leading-6",
                message.role === "user"
                  ? "bg-muted text-foreground"
                  : message.status === "error"
                    ? "border border-destructive/40 bg-destructive/10 text-destructive"
                    : "border border-border/60",
              )}
            >
              {message.text.length > 0 ? message.text : null}
              {message.status === "streaming" && message.text.length === 0 ? (
                <span className="inline-block animate-pulse text-muted-foreground">…</span>
              ) : null}
              {message.status === "streaming" && message.text.length > 0 ? (
                <span className="ml-0.5 inline-block h-3.5 w-px animate-pulse bg-foreground align-middle" />
              ) : null}
            </div>
          </div>
        ))}
      </div>

      {error ? (
        <p className="mx-4 mb-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs leading-5 text-destructive">
          {error}
        </p>
      ) : null}

      <div className="border-t border-border/60 p-3">
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit(draft);
            }
          }}
          rows={2}
          placeholder="Спроси про свой проект… Enter — отправить, Shift+Enter — перенос"
          className="w-full resize-none rounded-xl border border-border/60 bg-background p-3 text-sm leading-6 outline-none focus-visible:border-ring"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="text-[11px] leading-5 text-muted-foreground">
            {attempt && attempt.hintLevel > 0
              ? `попытка ${attempt.attempts} · подсказка ${attempt.hintLevel} из 5${
                  attempt.hint ? `: ${attempt.hint.toLowerCase()}` : ""
                }`
              : step
                ? `контекст шага: ${step.title}`
                : "без привязки к шагу"}
          </p>
          <button
            type="button"
            onClick={() => submit(draft)}
            disabled={draft.trim().length === 0 || isStreaming}
            className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity disabled:opacity-40"
          >
            {isStreaming ? "стрим…" : "Отправить"}
          </button>
        </div>
        {attempt?.exhausted ? (
          <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
            Попытки на этом шаге кончаются: наставник сменит формулировку
            {attempt.nextStepTitle ? ` или предложит шаг «${attempt.nextStepTitle}»` : ""}.
          </p>
        ) : null}
      </div>
    </section>
  );
}
