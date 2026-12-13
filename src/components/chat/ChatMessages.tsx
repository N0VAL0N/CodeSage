"use client";

import { useEffect, useRef, type ReactNode } from "react";

import { groupChatEvents, type ChatEventItem } from "@/lib/client/chat-events";
import { cn } from "@/lib/utils";

/**
 * Единый список сообщений для наставника и агента.
 *
 * Оба чата рисуют один и тот же пузырь, статус стрима и вложенные события
 * (вызовы инструментов, применённые патчи). Разница только в данных:
 * наставник присылает текст, агент — текст плюс шаги.
 */

export type { ChatEventItem } from "@/lib/client/chat-events";

export interface ChatItem {
  id: string;
  role: "user" | "assistant";
  /** Кто говорит: «ты», «CodeSage», «агент». */
  author: string;
  text: string;
  status: "streaming" | "done" | "error";
  /** Шаги инструментов под ответом агента. */
  events?: ChatEventItem[];
}

interface ChatMessagesProps {
  items: ChatItem[];
  /** Что показать вместо пустого чата: подсказки, быстрые задачи. */
  empty?: ReactNode;
  className?: string;
}

export function ChatMessages({ items, empty, className }: ChatMessagesProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [items]);

  return (
    <div
      ref={scrollRef}
      className={cn("min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4", className)}
    >
      {items.length === 0 ? empty : null}

      {items.map((item) => (
        <div
          key={item.id}
          className={cn(
            "flex flex-col gap-1",
            item.role === "user" ? "items-end" : "items-start",
          )}
        >
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{item.author}</p>
          <div
            className={cn(
              "max-w-[92%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm leading-6",
              item.role === "user"
                ? "bg-muted text-foreground"
                : item.status === "error"
                  ? "border border-destructive/40 bg-destructive/10 text-destructive"
                  : "border border-border/60",
            )}
          >
            {item.text.length > 0 ? item.text : null}
            {item.status === "streaming" && item.text.length === 0 ? (
              <span className="inline-block animate-pulse text-muted-foreground">…</span>
            ) : null}
            {item.status === "streaming" && item.text.length > 0 ? (
              <span className="ml-0.5 inline-block h-3.5 w-px animate-pulse bg-foreground align-middle" />
            ) : null}

            {item.events && item.events.length > 0 ? (
              <div className="mt-2 space-y-1 border-t border-border/40 pt-2">
                {groupChatEvents(item.events).map((entry) =>
                  entry.kind === "event" ? (
                    <details key={entry.event.id} className="text-[11px] leading-5 text-muted-foreground">
                      <summary className="cursor-pointer font-mono">{entry.event.label}</summary>
                      <p className="mt-1 whitespace-pre-wrap break-words font-mono text-[10px] leading-4">
                        {entry.event.detail}
                      </p>
                    </details>
                  ) : (
                    <details
                      key={entry.id}
                      className="rounded-lg border border-border/40 bg-muted/20 px-2 py-1.5 text-[11px] leading-5 text-muted-foreground"
                    >
                      <summary className="cursor-pointer font-mono">{entry.label}</summary>
                      <p className="mt-1 whitespace-pre-wrap break-words font-mono text-[10px] leading-4">
                        {entry.detail}
                      </p>
                    </details>
                  ),
                )}
              </div>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}
