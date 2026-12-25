"use client";

import { useCallback, useState } from "react";

import { ChatComposer } from "@/components/chat/ChatComposer";
import { ChatMessages, type ChatItem } from "@/components/chat/ChatMessages";
import type { ChatMessage, MentorAttempt } from "@/hooks/use-mentor-chat";
import type { PlanStep } from "@/lib/core/types";

interface MentorChatProps {
  messages: ChatMessage[];
  isStreaming: boolean;
  error: string | null;
  step: PlanStep | null;
  attempt: MentorAttempt | null;
  onSend: (message: string, stepId?: string | null) => void;
  onStop: () => void;
  onNewChat?: () => void;
}

const BASE_SUGGESTIONS = [
  "Опиши архитектуру этого проекта в двух абзацах.",
  "Где самое рискованное место? Не давай решение — задай наводящий вопрос.",
  "Какие части кода стоит прочитать в первую очередь?",
];

/** Сообщения наставника в общем формате чата: тот же пузырь, что у агента. */
function toChatItems(messages: ChatMessage[]): ChatItem[] {
  return messages.map((message) => ({
    id: message.id,
    role: message.role === "user" ? "user" : "assistant",
    author: message.role === "user" ? "ты" : "CodeSage",
    text: message.text,
    status: message.status,
    ...(message.thinking ? { thinking: message.thinking } : {}),
  }));
}

export function MentorChat({
  messages,
  isStreaming,
  error,
  step,
  attempt,
  onSend,
  onStop,
  onNewChat,
}: MentorChatProps) {
  const [draft, setDraft] = useState("");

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
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border/60">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
        <h2 className="text-sm font-medium">Наставник</h2>
        <div className="flex items-center gap-3">
          {isStreaming ? (
            <p className="text-[11px] text-muted-foreground">стрим идёт…</p>
          ) : (
            <p className="text-[11px] text-muted-foreground">сократический режим</p>
          )}
          {onNewChat && messages.length > 0 ? (
            <button
              type="button"
              onClick={onNewChat}
              className="text-[11px] text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Новый чат
            </button>
          ) : null}
        </div>
      </div>

      <ChatMessages
          items={toChatItems(messages)}
          empty={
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
          }
        />

      {error ? (
        <p className="mx-4 mb-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs leading-5 text-destructive">
          {error}
        </p>
      ) : null}

      <ChatComposer
        value={draft}
        onChange={setDraft}
        onSubmit={() => submit(draft)}
        streaming={isStreaming}
        onStop={onStop}
        placeholder="Спроси про свой проект… Enter — отправить, Shift+Enter — перенос"
        footnote={
          attempt && attempt.hintLevel > 0
            ? `попытка ${attempt.attempts} · подсказка ${attempt.hintLevel} из 5${
                attempt.hint ? `: ${attempt.hint.toLowerCase()}` : ""
              }`
            : step
              ? `контекст шага: ${step.title}`
              : "без привязки к шагу"
        }
        submitLabel="Отправить"
      />

      {attempt?.exhausted ? (
        <p className="px-4 pb-3 text-[11px] leading-5 text-muted-foreground">
          Попытки на этом шаге кончаются: наставник сменит формулировку
          {attempt.nextStepTitle ? ` или предложит шаг «${attempt.nextStepTitle}»` : ""}.
        </p>
      ) : null}
    </section>
  );
}
