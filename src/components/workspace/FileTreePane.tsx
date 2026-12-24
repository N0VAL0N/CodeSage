"use client";

import { useMemo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";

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
  /** Файловые операции редактора; агенту удаление и переименование недоступны. */
  onCreateFile?: (path: string) => void | Promise<unknown>;
  onRenameFile?: (from: string, to: string) => void | Promise<unknown>;
  onDeleteFile?: (path: string) => void | Promise<unknown>;
}

function normalizeNewPath(raw: string, basePath: string): string {
  const clean = raw.trim().replace(/\\/g, "/").replace(/^\/+/, '');
  if (!clean || clean.split('/').includes('..')) return '';
  if (clean.includes('/') || !basePath.includes('/')) return clean;
  return `${basePath.slice(0, basePath.lastIndexOf('/'))}/${clean}`;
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
  onCreateFile,
  onRenameFile,
  onDeleteFile,
}: FileTreePaneProps) {
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return files;
    return files.filter((path) => path.toLowerCase().includes(needle));
  }, [files, query]);

  const handleCreate = () => {
    const raw = window.prompt("Путь нового файла", activePath ? activePath.replace(/[^/]+$/, "new.ts") : "src/new.ts");
    if (!raw) return;
    const path = normalizeNewPath(raw, activePath);
    if (!path) {
      setNotice("Некорректный путь файла.");
      return;
    }
    if (files.includes(path)) {
      setNotice(`Файл ${path} уже существует.`);
      return;
    }
    setNotice(null);
    void onCreateFile?.(path);
  };

  const handleRename = () => {
    if (!activePath) return;
    const raw = window.prompt("Новое имя или путь файла", activePath);
    if (!raw || raw.trim() === activePath) return;
    const target = normalizeNewPath(raw, activePath);
    if (!target || target === activePath) {
      setNotice("Некорректный путь файла.");
      return;
    }
    if (files.includes(target)) {
      setNotice(`Файл ${target} уже существует.`);
      return;
    }
    setNotice(null);
    void onRenameFile?.(activePath, target);
  };

  const handleDelete = () => {
    if (!activePath) return;
    if (!window.confirm(`Удалить ${activePath}? Файл можно вернуть откатом чекпоинта.`)) return;
    setNotice(null);
    void onDeleteFile?.(activePath);
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-2xl border border-border/60">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
        <h2 className="text-sm font-medium">
          Файлы
          <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">
            {files.length > 0 ? files.length : ""}
          </span>
        </h2>
        <div className="flex items-center gap-1">
          {onCreateFile ? (
            <button
              type="button"
              onClick={handleCreate}
              aria-label="Создать файл"
              title="Создать файл"
              className="flex size-6 items-center justify-center rounded-md border border-border/60 text-muted-foreground transition-colors hover:text-foreground"
            >
              <Plus className="size-3" aria-hidden="true" />
            </button>
          ) : null}
          {onRenameFile ? (
            <button
              type="button"
              onClick={handleRename}
              disabled={!activePath}
              aria-label="Переименовать файл"
              title="Переименовать активный файл"
              className="flex size-6 items-center justify-center rounded-md border border-border/60 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
            >
              <Pencil className="size-3" aria-hidden="true" />
            </button>
          ) : null}
          {onDeleteFile ? (
            <button
              type="button"
              onClick={handleDelete}
              disabled={!activePath}
              aria-label="Удалить файл"
              title="Удалить активный файл"
              className="flex size-6 items-center justify-center rounded-md border border-border/60 text-muted-foreground transition-colors hover:text-destructive disabled:opacity-40"
            >
              <Trash2 className="size-3" aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={onOpenPalette}
            className="rounded-md border border-border/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:text-foreground"
            title="Палитра команд"
          >
            ⌘K
          </button>
        </div>
      </div>

      {notice ? <p role="status" className="border-b border-border/60 px-3 py-1.5 text-[11px] leading-4 text-muted-foreground">{notice}</p> : null}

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
