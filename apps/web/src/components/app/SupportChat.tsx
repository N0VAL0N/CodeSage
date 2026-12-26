"use client";

import { Send } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { SUPPORT_MAX_MESSAGES, SUPPORT_QUICK_QUESTIONS } from "@/lib/support/knowledge";
import { cn } from "@/lib/utils";

interface ChatEntry {
  role: "user" | "assistant";
  text: string;
}

const GREETING =
  "Здравствуйте! Я бот поддержки CodeSage. Спросите про тарифы и квоты, ключ вуза, классы, прогресс или предпросмотр: на частые вопросы отвечаю сразу из базы знаний, на остальные — через модель с теми же фактами.";

/**
 * Чат поддержки: короткая история, быстрые вопросы и запрос в `/api/support/chat`.
 * На сервер уходят только реплики диалога; пароли и ключи сюда писать не нужно.
 */
export function SupportChat() {
  const [entries, setEntries] = useState<ChatEntry[]>([
    { role: "assistant", text: GREETING },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask(question: string) {
    const trimmed = question.trim();
    if (trimmed.length === 0 || busy) return;

    const next: ChatEntry[] = [...entries, { role: "user", text: trimmed }];
    setEntries(next);
    setInput("");
    setError(null);
    setBusy(true);

    try {
      const response = await fetch("/api/support/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: next
            .slice(-SUPPORT_MAX_MESSAGES)
            .map((entry) => ({ role: entry.role, content: entry.text })),
        }),
      });
      const data = (await response.json()) as { answer?: string; error?: string };

      if (!response.ok || !data.answer) {
        setError(data.error ?? "Не удалось получить ответ. Попробуйте ещё раз.");
        return;
      }

      setEntries((current) => [...current, { role: "assistant", text: data.answer as string }]);
    } catch {
      setError("Сеть недоступна: проверьте соединение.");
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void ask(input);
  }

  return (
    <div className="rounded-2xl border border-border/60">
      <div
        role="log"
        aria-live="polite"
        aria-label="Диалог с ботом поддержки"
        className="flex max-h-[28rem] flex-col gap-3 overflow-y-auto p-4"
      >
        {entries.map((entry, index) => (
          <div
            key={`${entry.role}-${index}`}
            className={cn(
              "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-6 whitespace-pre-wrap",
              entry.role === "user"
                ? "ml-auto bg-foreground text-background"
                : "border border-border/60 bg-muted/40 text-foreground",
            )}
          >
            {entry.text}
          </div>
        ))}
        {busy ? (
          <p className="text-xs text-muted-foreground" role="status">
            Бот думает…
          </p>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="mx-4 mb-3 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs leading-5 text-destructive"
        >
          {error}
        </p>
      ) : null}

      <div className="border-t border-border/60 p-4">
        <div className="flex flex-wrap gap-1.5">
          {SUPPORT_QUICK_QUESTIONS.map((question) => (
            <button
              key={question}
              type="button"
              onClick={() => void ask(question)}
              disabled={busy}
              className="rounded-full border border-border/60 px-3 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-60"
            >
              {question}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="mt-3 flex items-end gap-2">
          <label htmlFor="support-question" className="sr-only">
            Вопрос в поддержку
          </label>
          <textarea
            id="support-question"
            rows={2}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void ask(input);
              }
            }}
            maxLength={2000}
            placeholder="Опишите вопрос: тариф, квота, ключ, класс, ошибка…"
            className="min-h-16 flex-1 resize-none rounded-xl border border-border/60 bg-background px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50"
          />
          <Button type="submit" disabled={busy || input.trim().length === 0} className="shrink-0">
            <Send className="size-4" aria-hidden="true" />
            Спросить
          </Button>
        </form>

        <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
          Бот отвечает по базе знаний продукта. Не отправляйте пароли, ключи активации и содержимое
          `.env` — для оплаты и счетов опишите запрос словами.
        </p>
      </div>
    </div>
  );
}
