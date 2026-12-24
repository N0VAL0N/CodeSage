"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Plus, Send, Square, X } from "lucide-react";

import type { ChatTab } from "@/lib/client/chat-tab";
import { cn } from "@/lib/utils";

interface MinimalComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  streaming: boolean;
  onStop?: () => void;
  mode: ChatTab;
  onModeChange: (next: ChatTab) => void;
  tutorOnly: boolean;
  files: readonly string[];
  attachments: readonly string[];
  onAttachmentsChange: (next: string[]) => void;
}

const MODES: ReadonlyArray<{ id: ChatTab; label: string; description: string }> = [
  { id: "agent", label: "Агент", description: "читает файлы, меняет код, терминал и git" },
  { id: "mentor", label: "Наставник", description: "объясняет и задаёт вопросы" },
];

/**
 * Поле задачи минималистичного воркспейса: вложения, режим и отправка внутри
 * одного поля. Enter отправляет, Shift+Enter переносит строку.
 */
export function MinimalComposer({
  value,
  onChange,
  onSubmit,
  streaming,
  onStop,
  mode,
  onModeChange,
  tutorOnly,
  files,
  attachments,
  onAttachmentsChange,
}: MinimalComposerProps) {
  const [openPanel, setOpenPanel] = useState<"mode" | "files" | null>(null);
  const [fileQuery, setFileQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openPanel) return;

    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpenPanel(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenPanel(null);
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openPanel]);

  const visibleFiles = useMemo(() => {
    const query = fileQuery.trim().toLowerCase();
    return files
      .filter((path) => query.length === 0 || path.toLowerCase().includes(query))
      .slice(0, 60);
  }, [fileQuery, files]);

  const modes = tutorOnly ? MODES.filter((item) => item.id === "mentor") : MODES;
  const currentMode = MODES.find((item) => item.id === mode) ?? MODES[0];
  const canSubmit = !streaming && value.trim().length > 0;
  const placeholder =
    mode === "agent"
      ? "Опишите задачу для агента..."
      : "Опишите задачу для наставника...";

  const toggleAttachment = (path: string) => {
    if (attachments.includes(path)) {
      onAttachmentsChange(attachments.filter((item) => item !== path));
      return;
    }
    if (attachments.length >= 5) return;
    onAttachmentsChange([...attachments, path]);
  };

  return (
    <div ref={rootRef}>
      <div className="rounded-2xl border border-border/60 bg-background p-3 shadow-sm transition-colors focus-within:border-ring">
        {attachments.length > 0 ? (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {attachments.map((path) => (
              <span
                key={path}
                className="inline-flex max-w-full items-center gap-1 rounded-full border border-border/60 bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground"
              >
                <span className="truncate">@{path}</span>
                <button
                  type="button"
                  aria-label={`Убрать ${path}`}
                  onClick={() => toggleAttachment(path)}
                  className="rounded-full p-0.5 hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null}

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
          className="min-h-[3.25rem] w-full resize-none bg-transparent text-sm leading-6 outline-none placeholder:text-muted-foreground"
        />

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className="relative">
            <button
              type="button"
              aria-label="Вложения"
              title="Добавить файл из песочницы"
              aria-haspopup="dialog"
              aria-expanded={openPanel === "files"}
              onClick={() => setOpenPanel((current) => (current === "files" ? null : "files"))}
              className={cn(
                "flex size-8 items-center justify-center rounded-lg border border-border/60 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                openPanel === "files" && "bg-muted text-foreground",
              )}
            >
              <Plus className="size-4" />
            </button>

            {openPanel === "files" ? (
              <div
                role="dialog"
                aria-label="Файлы для вложения"
                className="absolute bottom-full left-0 z-40 mb-2 w-72 rounded-xl border border-border/60 bg-background p-2 shadow-xl"
              >
                <input
                  value={fileQuery}
                  onChange={(event) => setFileQuery(event.target.value)}
                  placeholder="Найти файл…"
                  aria-label="Поиск файла для вложения"
                  className="w-full rounded-lg border border-border/60 bg-background px-2.5 py-1.5 text-xs outline-none focus-visible:border-ring"
                />
                <ul className="mt-1.5 max-h-56 space-y-0.5 overflow-auto">
                  {visibleFiles.length === 0 ? (
                    <li className="px-2 py-2 text-[11px] text-muted-foreground">Файлов нет.</li>
                  ) : (
                    visibleFiles.map((path) => {
                      const selected = attachments.includes(path);
                      return (
                        <li key={path}>
                          <button
                            type="button"
                            onClick={() => toggleAttachment(path)}
                            className={cn(
                              "flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left font-mono text-[11px] transition-colors hover:bg-muted",
                              selected ? "text-foreground" : "text-muted-foreground",
                            )}
                          >
                            <span className="min-w-0 truncate">{path}</span>
                            {selected ? <Check className="size-3.5 shrink-0" /> : null}
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
                <p className="mt-1.5 border-t border-border/60 px-1 pt-1.5 text-[10px] text-muted-foreground">
                  До 5 файлов: агент прочитает их, наставник увидит ссылки в запросе.
                </p>
              </div>
            ) : null}
          </div>

          <div className="relative">
            <button
              type="button"
              disabled={tutorOnly || streaming}
              aria-haspopup="listbox"
              aria-expanded={openPanel === "mode"}
              onClick={() => setOpenPanel((current) => (current === "mode" ? null : "mode"))}
              className={cn(
                "flex h-8 items-center gap-1.5 rounded-lg border border-border/60 px-2.5 text-xs transition-colors",
                tutorOnly || streaming
                  ? "cursor-default text-muted-foreground"
                  : "text-foreground hover:bg-muted",
              )}
            >
              <span>{currentMode.label}</span>
              {!tutorOnly ? <ChevronDown className="size-3.5 text-muted-foreground" /> : null}
            </button>

            {openPanel === "mode" && !tutorOnly ? (
              <div
                role="listbox"
                aria-label="Режим агента"
                className="absolute bottom-full left-0 z-40 mb-2 w-64 rounded-xl border border-border/60 bg-background p-1 shadow-xl"
              >
                {modes.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={item.id === mode}
                    onClick={() => {
                      onModeChange(item.id);
                      setOpenPanel(null);
                    }}
                    className={cn(
                      "flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted",
                      item.id === mode && "bg-muted/70",
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block text-xs font-medium">{item.label}</span>
                      <span className="mt-0.5 block text-[10px] leading-4 text-muted-foreground">
                        {item.description}
                      </span>
                    </span>
                    {item.id === mode ? <Check className="mt-0.5 size-3.5 shrink-0" /> : null}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <p className="hidden text-[11px] text-muted-foreground sm:block">
            Enter — отправить · Shift+Enter — новая строка
          </p>

          <button
            type="button"
            aria-label={streaming ? "Остановить" : "Отправить"}
            title={streaming ? "Остановить" : "Отправить"}
            onClick={() => {
              if (streaming) {
                onStop?.();
                return;
              }
              if (canSubmit) onSubmit();
            }}
            disabled={streaming ? !onStop : !canSubmit}
            className={cn(
              "ml-auto flex size-9 items-center justify-center rounded-xl transition-colors disabled:opacity-100",
              streaming
                ? "bg-foreground text-background hover:bg-foreground/90"
                : "bg-blue-600 text-white shadow-sm hover:bg-blue-500 disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none",
            )}
          >
            {streaming ? <Square className="size-3.5" /> : <Send className="size-4" />}
          </button>
        </div>
      </div>

      <p className="mt-2 text-center text-[11px] text-muted-foreground sm:hidden">
        Enter — отправить · Shift+Enter — новая строка
      </p>
    </div>
  );
}


