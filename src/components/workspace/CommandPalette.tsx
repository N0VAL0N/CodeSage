"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { filterCommands, type Command } from "@/lib/client/commands";
import { cn } from "@/lib/utils";

interface CommandPaletteProps {
  commands: readonly Command[];
  onClose: () => void;
  onRun: (command: Command) => void;
}

/**
 * Палитра команд `Cmd/Ctrl+K`: открыть файл, собрать предпросмотр, сменить
 * контур, сделать чекпоинт. Список — данные (`src/lib/client/commands.ts`),
 * поиск — чистая функция со своими тестами.
 */
export function CommandPalette({ commands, onClose, onRun }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => filterCommands(commands, query), [commands, query]);
  const active = results.length === 0 ? -1 : Math.min(index, results.length - 1);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleQueryChange = useCallback((value: string) => {
    setQuery(value);
    setIndex(0);
  }, []);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (results.length === 0) return;

        const step = event.key === "ArrowDown" ? 1 : -1;
        setIndex((current) => {
          const from = Math.min(current, results.length - 1);
          return (from + step + results.length) % results.length;
        });
        return;
      }

      if (event.key === "Enter") {
        event.preventDefault();
        const chosen = results[active];
        if (chosen) onRun(chosen);
      }
    },
    [active, onClose, onRun, results],
  );

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-background/70 p-4 pt-[10vh] backdrop-blur-sm">
      <button
        type="button"
        aria-label="Закрыть палитру команд"
        onClick={onClose}
        className="absolute inset-0 cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Палитра команд"
        className="relative flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-popover shadow-xl"
      >
        <label className="sr-only" htmlFor="command-palette-input">
          Поиск команды или файла
        </label>
        <input
          id="command-palette-input"
          ref={inputRef}
          value={query}
          onChange={(event) => handleQueryChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Файл, действие или контур…"
          spellCheck={false}
          autoComplete="off"
          className="w-full border-b border-border/60 bg-transparent px-4 py-3 text-sm outline-none"
        />

        <ul className="min-h-0 flex-1 overflow-y-auto p-2">
          {results.length === 0 ? (
            <li className="px-2 py-6 text-center text-xs text-muted-foreground">
              Ничего не нашлось. Попробуй имя файла или «чекпоинт».
            </li>
          ) : (
            results.map((command, position) => (
              <li key={command.id}>
                <button
                  type="button"
                  onClick={() => onRun(command)}
                  onMouseEnter={() => setIndex(position)}
                  className={cn(
                    "flex w-full items-baseline justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-sm transition-colors",
                    position === active ? "bg-muted text-foreground" : "text-muted-foreground",
                  )}
                >
                  <span className="min-w-0 truncate font-mono text-xs">{command.title}</span>
                  <span className="shrink-0 text-[10px] uppercase tracking-wide opacity-70">
                    {command.hint ?? command.group}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>

        <p className="border-t border-border/60 px-4 py-2 text-[10px] text-muted-foreground">
          ↑↓ — выбор · Enter — выполнить · Esc — закрыть
        </p>
      </div>
    </div>
  );
}
