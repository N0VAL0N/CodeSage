"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  replaceInProjectFiles,
  searchProjectFiles,
  type ProjectFileText,
  type ProjectSearchMatch,
} from "@/lib/client/project-search";
import { cn } from "@/lib/utils";

interface ProjectSearchPanelProps {
  files: readonly string[];
  readFile: (path: string) => Promise<string>;
  writeFile: (path: string, content: string) => Promise<void>;
  onReveal: (path: string, line: number) => void;
  onClose: () => void;
}

const SEARCH_DEBOUNCE_MS = 200;

export function ProjectSearchPanel({
  files,
  readFile,
  writeFile,
  onReveal,
  onClose,
}: ProjectSearchPanelProps) {
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [matches, setMatches] = useState<ProjectSearchMatch[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const loadTexts = useCallback(async (): Promise<ProjectFileText[]> => {
    return Promise.all(files.map(async (path) => ({ path, content: await readFile(path) })));
  }, [files, readFile]);

  useEffect(() => {
    if (!query) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      setBusy(true);
      void loadTexts()
        .then((texts) => {
          if (cancelled) return;
          setMatches(searchProjectFiles(texts, query, { caseSensitive }));
          setNotice(null);
        })
        .finally(() => {
          if (!cancelled) setBusy(false);
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [caseSensitive, loadTexts, query]);

  const visibleMatches = useMemo(() => (query ? matches : []), [matches, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, ProjectSearchMatch[]>();
    for (const match of visibleMatches) {
      const list = map.get(match.path);
      if (list) list.push(match);
      else map.set(match.path, [match]);
    }
    return [...map.entries()];
  }, [visibleMatches]);

  const handleReplaceAll = useCallback(async () => {
    if (!query) return;
    setBusy(true);
    try {
      const texts = await loadTexts();
      const result = replaceInProjectFiles(texts, query, replacement, { caseSensitive });
      const changed = result.files.filter(
        (file, index) => file.content !== texts[index].content,
      );
      for (const file of changed) {
        await writeFile(file.path, file.content);
      }
      setNotice(
        result.replacements > 0
          ? `Заменено ${result.replacements} совпадений в ${changed.length} файлах.`
          : "Совпадений для замены нет.",
      );
      setMatches(searchProjectFiles(result.files, query, { caseSensitive }));
    } finally {
      setBusy(false);
    }
  }, [caseSensitive, loadTexts, query, replacement, writeFile]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-background/60 p-4 pt-16 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Поиск по проекту"
    >
      <section className="flex max-h-[75vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border/60 bg-background shadow-2xl">
        <header className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
          <h2 className="text-sm font-medium">Поиск и замена по проекту</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть поиск"
            className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="space-y-2 border-b border-border/60 px-4 py-3">
          <label className="sr-only" htmlFor="project-search-query">
            Что найти
          </label>
          <input
            ref={inputRef}
            id="project-search-query"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Что найти в файлах проекта"
            spellCheck={false}
            className="w-full rounded-lg border border-border/60 bg-background px-3 py-1.5 font-mono text-xs outline-none focus-visible:border-ring"
          />
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="project-search-replacement">
              На что заменить
            </label>
            <input
              id="project-search-replacement"
              value={replacement}
              onChange={(event) => setReplacement(event.target.value)}
              placeholder="Заменить на…"
              spellCheck={false}
              className="min-w-[10rem] flex-1 rounded-lg border border-border/60 bg-background px-3 py-1.5 font-mono text-xs outline-none focus-visible:border-ring"
            />
            <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={caseSensitive}
                onChange={(event) => setCaseSensitive(event.target.checked)}
              />
              учитывать регистр
            </label>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || query.length === 0 || visibleMatches.length === 0}
              onClick={() => void handleReplaceAll()}
            >
              Заменить все
            </Button>
          </div>
          <p role="status" className="text-[11px] leading-5 text-muted-foreground">
            {busy
              ? "Ищу…"
              : notice
                ? notice
                : query
                  ? `${visibleMatches.length} совпадений в ${grouped.length} файлах`
                  : "Введите запрос — поиск идёт по всем текстовым файлам песочницы."}
          </p>
        </form>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {grouped.length === 0 ? (
            <p className="p-4 text-center text-xs text-muted-foreground">
              {query && !busy ? "Ничего не найдено." : "Результаты появятся здесь."}
            </p>
          ) : (
            <ul className="space-y-3">
              {grouped.map(([path, pathMatches]) => (
                <li key={path}>
                  <p className="truncate font-mono text-[11px] font-medium text-foreground">
                    {path} <span className="text-muted-foreground">· {pathMatches.length}</span>
                  </p>
                  <ul className="mt-1 space-y-0.5">
                    {pathMatches.map((match) => (
                      <li key={`${match.line}:${match.column}`}>
                        <button
                          type="button"
                          onClick={() => {
                            onReveal(match.path, match.line);
                            onClose();
                          }}
                          className={cn(
                            "flex w-full items-baseline gap-2 rounded-lg px-2 py-1 text-left font-mono text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                          )}
                        >
                          <span className="w-8 shrink-0 text-right text-[10px]">{match.line}</span>
                          <span className="min-w-0 truncate">{match.text.trim() || " "}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

