"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { MonacoCodeEditor } from "@/components/workspace/MonacoCodeEditor";
import type { IdeEngineApi } from "@/hooks/use-ide-engine";
import {
  closeEditorTab,
  getEditorTabsSnapshot,
  getServerEditorTabsSnapshot,
  openEditorTab,
  subscribeEditorTabs,
} from "@/lib/client/editor-tabs";
import {
  getEditorSettingsSnapshot,
  getServerEditorSettingsSnapshot,
  subscribeEditorSettings,
} from "@/lib/client/editor-settings";
import { setActiveCode } from "@/lib/client/editor-state";
import { missingExternalPackages } from "@/lib/client/editor-diagnostics";
import { formatSource, prettierParserForPath } from "@/lib/client/format";
import { cn } from "@/lib/utils";

/** Задержка снимка: писать полпроекта в localStorage на каждое нажатие клавиши незачем. */
const PERSIST_DELAY_MS = 800;

export interface EditorReveal {
  path: string;
  line: number;
  nonce: number;
}

interface EditorPaneProps {
  ide: IdeEngineApi;
  activePath: string;
  isBooting: boolean;
  /** На телефоне редактор теперь тоже редактируемый; пропс оставлен для заданий. */
  readOnly: boolean;
  onSelectFile?: (path: string) => void;
  onReveal?: (path: string, line: number) => void;
  reveal?: EditorReveal | null;
  onOpenProjectSearch?: () => void;
}

/**
 * Редактор активного файла виртуальной ФС.
 *
 * Вкладки и настройки живут в клиентских сторах, Monaco — в `MonacoCodeEditor`.
 * Текст приходит из движка и туда же уходит; снимок в localStorage — по
 * дебаунсу (или по Ctrl+S, если автосохранение выключено). `revision` из
 * движка сообщает, что файл изменился не нами (например, применён диффом
 * агента), и тогда буфер перечитывается.
 */
export function EditorPane({
  ide,
  activePath,
  isBooting,
  readOnly,
  onSelectFile,
  onReveal,
  reveal,
  onOpenProjectSearch,
}: EditorPaneProps) {
  const { files, changes, readFile, writeFile, persist, refreshGit, revision } = ide;
  const settings = useSyncExternalStore(
    subscribeEditorSettings,
    getEditorSettingsSnapshot,
    getServerEditorSettingsSnapshot,
  );
  const rememberedTabs = useSyncExternalStore(
    subscribeEditorTabs,
    getEditorTabsSnapshot,
    getServerEditorTabsSnapshot,
  );

  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const draftRef = useRef("");
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const missingExternal = useMemo(
    () => missingExternalPackages(draft, files),
    [draft, files],
  );

  const tabs = useMemo(() => {
    const existing = new Set(files);
    const list = rememberedTabs.filter((path) => existing.has(path));
    if (activePath && existing.has(activePath) && !list.includes(activePath)) {
      list.push(activePath);
    }
    return list;
  }, [activePath, files, rememberedTabs]);

  useEffect(
    () => () => {
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (activePath) openEditorTab(activePath);
  }, [activePath]);

  useEffect(() => {
    if (!activePath) return;

    let cancelled = false;
    void readFile(activePath).then((content) => {
      if (cancelled) return;

      // Наставник берёт этот снимок в динамическую часть промпта.
      setActiveCode({ path: activePath, content });

      // Свои же правки возвращаются из ФС теми же байтами: не сбиваем курсор.
      if (content === draftRef.current) return;

      draftRef.current = content;
      setDraft(content);
    });

    return () => {
      cancelled = true;
    };
  }, [activePath, readFile, revision]);

  const persistNow = useCallback(() => {
    persist("правки в редакторе");
    // Панель «История» должна видеть правки без ручного «обновить».
    void refreshGit();
  }, [persist, refreshGit]);

  const schedulePersist = useCallback(() => {
    if (!settings.autoSave) return;
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    persistTimerRef.current = setTimeout(() => {
      persistTimerRef.current = null;
      persistNow();
    }, PERSIST_DELAY_MS);
  }, [persistNow, settings.autoSave]);

  const applyValue = useCallback(
    (value: string) => {
      if (readOnly || !activePath) return;

      draftRef.current = value;
      setDraft(value);
      setActiveCode({ path: activePath, content: value });
      void writeFile(activePath, value);
      schedulePersist();
    },
    [activePath, readOnly, schedulePersist, writeFile],
  );

  const handleChange = useCallback(
    (value: string) => {
      setNotice(null);
      applyValue(value);
    },
    [applyValue],
  );

  const handleSave = useCallback(() => {
    if (readOnly || !activePath) return;
    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    persistNow();
    setNotice("Снимок сохранён на устройстве.");
  }, [activePath, persistNow, readOnly]);

  const handleFormat = useCallback(async () => {
    if (readOnly || !activePath) return;

    const result = await formatSource(activePath, draftRef.current, { tabWidth: settings.tabSize });
    if (!result.ok) {
      setNotice(result.error ?? "Не удалось отформатировать файл.");
      return;
    }

    applyValue(result.code);
    setNotice("Файл отформатирован.");
  }, [activePath, applyValue, readOnly, settings.tabSize]);

  const handleGoToDefinition = useCallback(
    async (word: string) => {
      if (!word.trim()) return;
      const matches = await ide.findSymbols(word);
      const target = matches.find((match) => match.path !== activePath) ?? matches[0];
      if (!target) {
        setNotice(`Символ «${word}» не найден в индексе.`);
        return;
      }
      setNotice(null);
      onReveal?.(target.path, target.line);
    },
    [activePath, ide, onReveal],
  );

  const handleCloseTab = useCallback(
    (path: string) => {
      const next = closeEditorTab(path);
      if (path !== activePath) return;
      const existing = new Set(files);
      const fallback = next.find((candidate) => existing.has(candidate)) ?? "";
      onSelectFile?.(fallback);
    },
    [activePath, files, onSelectFile],
  );

  if (isBooting) {
    return (
      <div
        aria-hidden
        className="flex min-h-[24rem] flex-1 flex-col gap-2 rounded-2xl border border-border/60 p-4"
      >
        {Array.from({ length: 10 }, (_, index) => (
          <div
            key={index}
            className="h-3 animate-pulse rounded bg-muted"
            style={{ width: `${85 - (index % 4) * 12}%` }}
          />
        ))}
      </div>
    );
  }

  if (!activePath) {
    return (
      <div className="flex min-h-[24rem] flex-1 items-center justify-center rounded-2xl border border-dashed border-border/60 p-6 text-center text-xs leading-5 text-muted-foreground">
        Файл не выбран. Открой папку проекта или выбери файл в панели слева.
      </div>
    );
  }

  return (
    <div className="flex min-h-[24rem] flex-1 flex-col gap-2">
      {tabs.length > 0 ? (
        <div
          role="tablist"
          aria-label="Открытые файлы"
          className="flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-border/60 p-1"
        >
          {tabs.map((path) => {
            const active = path === activePath;
            const changed = changes.some((change) => change.path === path);
            return (
              <div
                key={path}
                className={cn(
                  "flex max-w-[14rem] shrink-0 items-center rounded-lg text-[11px] transition-colors",
                  active
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  title={changed ? `${path} · есть изменения` : path}
                  onClick={() => onSelectFile?.(path)}
                  className="flex min-w-0 items-center gap-1.5 px-2 py-1"
                >
                  <span className="truncate font-mono">{path.split("/").pop()}</span>
                  {changed ? (
                    <span
                      aria-label="изменён"
                      title="есть изменения"
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        active ? "bg-background" : "bg-foreground/60",
                      )}
                    />
                  ) : null}
                </button>
                <button
                  type="button"
                  aria-label={`Закрыть ${path}`}
                  title="Закрыть вкладку"
                  onClick={() => handleCloseTab(path)}
                  className="mr-1 rounded px-1 text-[13px] leading-none opacity-60 transition-opacity hover:opacity-100"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 truncate font-mono text-[11px] text-muted-foreground">
          {activePath}
          {readOnly ? " · только чтение" : ""}
          {settings.autoSave ? "" : " · сохранение по Ctrl+S"}
        </p>
        <div className="flex items-center gap-2">
          {prettierParserForPath(activePath) ? (
            <button
              type="button"
              onClick={() => void handleFormat()}
              disabled={readOnly}
              className="rounded-md border border-border/60 px-2 py-0.5 text-[10px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
              title="Форматировать документ (Shift+Alt+F)"
            >
              Формат
            </button>
          ) : null}
          <button
            type="button"
            onClick={onOpenProjectSearch}
            className="rounded-md border border-border/60 px-2 py-0.5 text-[10px] text-muted-foreground transition-colors hover:text-foreground"
            title="Поиск по проекту (Ctrl+Shift+F)"
          >
            Поиск по проекту
          </button>
          <span className="hidden font-mono text-[10px] text-muted-foreground sm:inline">
            F12 · {settings.tabSize} пробела
          </span>
        </div>
      </div>

      {missingExternal.length > 0 ? (
        <p
          role="status"
          className="rounded-lg border border-border/60 bg-muted/40 px-3 py-1.5 text-[11px] leading-5 text-muted-foreground"
        >
          Внешние зависимости не установлены: {missingExternal.join(", ")}. Диагностика
          импортов скрыта; предпросборка берёт React из esm.sh.
        </p>
      ) : null}

      {notice ? (
        <p role="status" className="text-[11px] leading-5 text-muted-foreground">
          {notice}
        </p>
      ) : null}

      <MonacoCodeEditor
        fileName={activePath}
        value={draft}
        onChange={handleChange}
        readOnly={readOnly}
        revealLine={reveal?.path === activePath ? reveal.line : null}
        revealNonce={reveal?.nonce}
        onGoToDefinition={(word) => void handleGoToDefinition(word)}
        onOpenProjectSearch={onOpenProjectSearch}
        onFormat={() => void handleFormat()}
        onSave={handleSave}
      />
    </div>
  );
}
