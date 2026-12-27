"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ChevronDown, Plus, Sparkles } from "lucide-react";

import { MarkdownText } from "@/components/chat/MarkdownText";
import { groupChatEvents, type ChatEventItem } from "@/lib/client/chat-events";
import type { FollowUpSuggestion } from "@/lib/core/agent/suggestions";
import { cn } from "@/lib/utils";

/**
 * Единый список сообщений для наставника и агента.
 *
 * Оба чата рисуют один и тот же пузырь, статус стрима и свернутый блок
 * размышлений/шагов. Разница только в данных: наставник присылает текст плюс
 * reasoning модели, агент — текст, reasoning и события инструментов.
 */

export type { ChatEventItem } from "@/lib/client/chat-events";

export interface ChatItem {
  id: string;
  role: "user" | "assistant";
  /** Кто говорит: «ты», «CodeSage», «агент». */
  author: string;
  text: string;
  status: "streaming" | "done" | "error";
  /**
   * Промежуточные рассуждения: reasoning-дельта модели и текст раундов с
   * инструментами. Показываются в свёрнутом блоке, а не в итоговом ответе.
   */
  thinking?: string;
  /** Шаги инструментов под ответом агента. */
  events?: ChatEventItem[];
  /** Кнопки следующего шага: пользователь выбирает явно. */
  suggestions?: FollowUpSuggestion[];
}

interface ChatMessagesProps {
  items: ChatItem[];
  /** Что показать вместо пустого чата: подсказки, быстрые задачи. */
  empty?: ReactNode;
  className?: string;
  /** Нажатие на кнопку-рекомендацию: отправляет её prompt новым ходом. */
  onSuggestion?: (prompt: string) => void;
}

export function ChatMessages({ items, empty, className, onSuggestion }: ChatMessagesProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [items]);

  return (
    <div
      ref={scrollRef}
      role="log"
      aria-label="Диалог"
      className={cn("scroll-slim min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4", className)}
    >
      {items.length === 0 ? empty : null}

      {items.map((item) => {
        const thinking = item.thinking?.trim() ?? "";
        const hasThinking = thinking.length > 0;
        const timeline = item.events && item.events.length > 0 ? groupChatEvents(item.events) : [];
        const hasSteps = timeline.length > 0;
        const detailsTitle =
          hasThinking && hasSteps ? "Размышления и шаги" : hasThinking ? "Размышления" : "Шаги работы";

        return (
          <div
            key={item.id}
            className={cn(
              "flex flex-col gap-1",
              item.role === "user" ? "items-end" : "items-start",
            )}
          >
            <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">
              {item.role === "assistant" ? (
                <Sparkles className="size-3 text-primary" aria-hidden="true" />
              ) : null}
              {item.author}
            </p>
            <div
              className={cn(
                "max-w-[92%] break-words rounded-2xl px-3 py-2 text-sm leading-6",
                item.role === "user" && "whitespace-pre-wrap bg-muted text-foreground",
                item.role === "assistant" &&
                  (item.status === "error"
                    ? "border border-destructive/40 bg-destructive/10 text-destructive"
                    : "border border-border/50 bg-muted/15"),
              )}
            >
              {item.role === "assistant" && (hasThinking || hasSteps) ? (
                <details className="group mb-2 rounded-xl border border-border/50 bg-muted/20 px-2.5 py-2 text-[11px] leading-5 text-muted-foreground">
                  <summary className="flex cursor-pointer list-none select-none items-center gap-1.5 font-medium [&::-webkit-details-marker]:hidden">
                    <ChevronDown
                      className="size-3 shrink-0 transition-transform group-open:rotate-180"
                      aria-hidden="true"
                    />
                    <span>{detailsTitle}</span>
                    {item.status === "streaming" && item.text.length === 0 ? (
                      <span className="animate-pulse">…</span>
                    ) : null}
                    {hasSteps ? (
                      <span className="font-mono text-[10px] opacity-70">
                        · {item.events?.length}
                      </span>
                    ) : null}
                  </summary>

                  <div className="mt-2 space-y-2 border-t border-border/40 pt-2">
                    {hasThinking ? (
                      <div className="space-y-1">
                        <p className="text-[10px] uppercase tracking-wide text-muted-foreground/70">
                          Рассуждения
                        </p>
                        <p className="whitespace-pre-wrap break-words font-mono text-[11px] leading-5">
                          {thinking}
                        </p>
                      </div>
                    ) : null}

                    {hasSteps ? (
                      <div className="space-y-1 border-l border-border/40 pl-2">
                        {timeline.map((entry) => {
                          const key = entry.kind === "event" ? entry.event.id : entry.id;
                          const label = entry.kind === "event" ? entry.event.label : entry.label;
                          const detail = entry.kind === "event" ? entry.event.detail : entry.detail;

                          return (
                            <details
                              key={key}
                              className="rounded-lg border border-border/40 bg-background/40 px-2 py-1.5"
                            >
                              <summary className="flex cursor-pointer list-none items-center gap-1.5 font-mono [&::-webkit-details-marker]:hidden">
                                <ChevronDown className="size-3 shrink-0 opacity-60" aria-hidden="true" />
                                <span className="truncate">{label}</span>
                              </summary>
                              <p className="mt-1 whitespace-pre-wrap break-words font-mono text-[10px] leading-4">
                                {detail}
                              </p>
                            </details>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                </details>
              ) : null}

              {item.role === "user" ? (
                item.text.length > 0 ? item.text : null
              ) : item.text.length > 0 ? (
                <MarkdownText text={item.text} />
              ) : null}

              {item.status === "streaming" && item.text.length === 0 ? (
                <span className="inline-block animate-pulse text-muted-foreground">…</span>
              ) : null}
              {item.status === "streaming" && item.text.length > 0 ? (
                <span className="ml-0.5 inline-block h-3.5 w-px animate-pulse bg-foreground align-middle" />
              ) : null}
            </div>
            {item.role === "assistant" &&
            item.status === "done" &&
            item.suggestions &&
            item.suggestions.length > 0 ? (
              <div className="flex max-w-[92%] flex-wrap gap-2" aria-label="Что сделать дальше">
                {item.suggestions.map((suggestion) => (
                  <button
                    key={suggestion.label}
                    type="button"
                    onClick={() => onSuggestion?.(suggestion.prompt)}
                    disabled={!onSuggestion}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/30 px-3 py-1 text-left text-[11px] leading-5 text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary/10 hover:text-foreground disabled:opacity-50"
                  >
                    <Plus className="size-3 shrink-0" aria-hidden="true" />
                    {suggestion.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
