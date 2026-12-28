"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { SHELL_COMMANDS } from "@/lib/ide/shell";

const QUICK_COMMANDS = ["ls", "ls src", "cat package.json"] as const;

interface TerminalPaneProps {
  logs: readonly string[];
  onRun: (command: string) => Promise<unknown>;
  /** В минималистичной правой панели терминал открыт сразу. */
  defaultOpen?: boolean;
}

/**
 * Мини-терминал поверх виртуальной ФС: поддерживаемые команды — `SHELL_COMMANDS`
 * из `lib/ide/shell` (тот же список видят агент и пользователь).
 * Это не «единственный вывод» — результат работы виден в файлах, диффах и
 * предпросмотре; лог здесь только для тех, кто спрашивает напрямую.
 */
export function TerminalPane({ logs, onRun, defaultOpen = false }: TerminalPaneProps) {
  const [command, setCommand] = useState<string>("ls");
  const [open, setOpen] = useState(defaultOpen);
  const logsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = logsRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [logs]);

  const handleRun = useCallback(async () => {
    const trimmed = command.trim();
    if (!trimmed) return;
    await onRun(trimmed);
  }, [command, onRun]);

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="rounded-2xl border border-border/60"
    >
      <summary className="cursor-pointer px-3 py-2 text-xs text-muted-foreground">
        Терминал песочницы · {logs.length > 0 ? `${logs.length} строк` : "пусто"}
      </summary>

      <div className="border-t border-border/60">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2">
          <p aria-hidden className="font-mono text-[11px] text-muted-foreground">
            $
          </p>
          <label className="sr-only" htmlFor="workspace-terminal-input">
            Команда терминала
          </label>
          <input
            id="workspace-terminal-input"
            value={command}
            onChange={(event) => setCommand(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void handleRun();
            }}
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent font-mono text-[11px] outline-none"
          />
          <Button variant="outline" size="sm" onClick={() => void handleRun()}>
            Выполнить
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5 px-3 pb-2">
          {QUICK_COMMANDS.map((quick) => (
            <button
              key={quick}
              type="button"
              onClick={() => setCommand(quick)}
              className="rounded-full border border-border/60 px-2 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:bg-muted"
            >
              {quick}
            </button>
          ))}
        </div>

        <div
          ref={logsRef}
          role="log"
          aria-label="Вывод терминала"
          className="max-h-40 overflow-auto border-t border-border/40 px-3 py-2 font-mono text-[11px] leading-5 text-muted-foreground"
        >
          {logs.length === 0 ? (
            <p>
              Терминал работает поверх виртуальной ФС: {SHELL_COMMANDS.join(", ")}. Пайпы, перенаправления и
              sed/grep не поддерживаются.
            </p>
          ) : (
            logs.map((line, index) => (
              <p key={`${index}-${line.slice(0, 12)}`} className="whitespace-pre-wrap">
                {line}
              </p>
            ))
          )}
        </div>
      </div>
    </details>
  );
}
