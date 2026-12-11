"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface FileTreePaneProps {
  files: readonly string[];
  activePath: string;
  /** Пока движок (wasm) поднимается, вместо пустого состояния — скелетон. */
  isBooting: boolean;
  onSelect: (path: string) => void;
  onOpenFolder: () => void;
  onOpenPalette: () => void;
}

/**
 * Файлы виртуальной ФС: быстрый фильтр и выбор активного файла.
 * Поиск по всем файлам живёт в палитре команд — здесь только фильтр списка.
 */
export function FileTreePane({
  files,
  activePath,
  isBooting,
  onSelect,
  onOpenFolder,
  onOpenPalette,
}: FileTreePaneProps) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return files;
    return files.filter((path) => path.toLowerCase().includes(needle));
  }, [files, query]);

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-2xl border border-border/60">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
        <h2 className="text-sm font-medium">
          Файлы
          <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">
            {files.length > 0 ? files.length : ""}
          </span>
        </h2>
        <button
          type="button"
          onClick={onOpenPalette}
          className="rounded-md border border-border/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:text-foreground"
          title="Палитра команд"
        >
          ⌘K
        </button>
      </div>

      {files.length > 0 ? (
        <div className="border-b border-border/60 px-3 py-2">
          <label className="sr-only" htmlFor="workspace-file-filter">
            Фильтр файлов
          </label>
          <input
            id="workspace-file-filter"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="фильтр по пути"
            spellCheck={false}
            className="w-full rounded-lg border border-border/60 bg-background px-2 py-1 font-mono text-[11px] outline-none focus-visible:border-ring"
          />
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {isBooting ? (
          <ul aria-hidden className="space-y-1.5 p-1">
            {Array.from({ length: 7 }, (_, index) => (
              <li
                key={index}
                className="h-4 animate-pulse rounded bg-muted"
                style={{ width: `${70 - index * 5}%` }}
              />
            ))}
          </ul>
        ) : files.length === 0 ? (
          <div className="space-y-3 p-2 text-[11px] leading-5 text-muted-foreground">
            <p>
              Песочница пуста: в памяти вкладки нет исходников и в браузере нет снимка проекта.
            </p>
            <Button variant="outline" size="sm" onClick={onOpenFolder}>
              Открыть папку
            </Button>
            <p>Папку читают Chrome и Edge; в остальных браузерах остаётся снимок в localStorage.</p>
          </div>
        ) : filtered.length === 0 ? (
          <p className="p-2 text-[11px] leading-5 text-muted-foreground">
            Ничего не найдено. Сбрось фильтр или открой палитру команд.
          </p>
        ) : (
          <ul className="space-y-0.5 font-mono text-[11px] leading-5">
            {filtered.map((path) => {
              const isActive = activePath === path;

              return (
                <li key={path}>
                  <button
                    type="button"
                    onClick={() => onSelect(path)}
                    aria-current={isActive ? "true" : undefined}
                    title={path}
                    className={cn(
                      "w-full truncate rounded-lg px-2 py-1 text-left transition-colors",
                      isActive
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {path}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
