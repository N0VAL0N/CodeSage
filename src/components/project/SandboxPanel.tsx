"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { CodeEditor } from "@/components/app/CodeEditor";
import { Button } from "@/components/ui/button";
import type { IdeEngineApi } from "@/hooks/use-ide-engine";
import { setActiveCode } from "@/lib/client/editor-state";
import type { ProjectSourceFile } from "@/lib/client/project-source";
import { cn } from "@/lib/utils";

interface SandboxPanelProps {
  /** Движок поднят в ProjectSessionView: им же пользуются шапка воркспейса и история. */
  ide: IdeEngineApi;
  /** Исходники импортированного проекта (живут в памяти вкладки). */
  files: ProjectSourceFile[];
  projectName: string;
}

const QUICK_COMMANDS = ["ls", "ls src", "cat package.json"] as const;

/** Задержка снимка: писать полпроекта в localStorage на каждое нажатие клавиши незачем. */
const PERSIST_DELAY_MS = 800;

/**
 * Песочница на самописном движке: виртуальная ФС в памяти, мини-терминал,
 * сборка esbuild-wasm и предпросмотр в iframe. Ни один файл не уходит на сервер.
 */
export function SandboxPanel({ ide, files, projectName }: SandboxPanelProps) {
  const { readFile, writeFile, run, buildPreview, persist, refreshGit } = ide;

  const loadedRef = useRef(false);
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logsRef = useRef<HTMLDivElement>(null);

  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [command, setCommand] = useState<string>("ls");

  // Активный файл выводим из состояния движка, а не синхронизируем эффектом.
  const activePath = selectedPath ?? ide.files[0] ?? "";

  // Песочницу наполняем один раз: исходники проекта важнее снимка, иначе — снимок.
  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    void ide.bootstrap(files);
  }, [files, ide]);

  useEffect(
    () => () => {
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    },
    [],
  );

  /** Снимок в localStorage с задержкой: перезагрузка вкладки больше не стирает правки. */
  const schedulePersist = useCallback(() => {
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    persistTimerRef.current = setTimeout(() => {
      persistTimerRef.current = null;
      persist("правки в редакторе");
      // Панель «История» должна видеть правки без ручного «обновить».
      void refreshGit();
    }, PERSIST_DELAY_MS);
  }, [persist, refreshGit]);

  useEffect(() => {
    if (!activePath) return;

    let cancelled = false;
    void readFile(activePath).then((content) => {
      if (cancelled) return;
      setDraft(content);
      // Наставник берёт этот снимок в динамическую часть промпта.
      setActiveCode({ path: activePath, content });
    });

    return () => {
      cancelled = true;
    };
  }, [activePath, readFile]);

  useEffect(() => {
    const node = logsRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [ide.logs]);

  const handleDraftChange = useCallback(
    (value: string) => {
      setDraft(value);
      if (!activePath) return;
      void writeFile(activePath, value);
      setActiveCode({ path: activePath, content: value });
      schedulePersist();
    },
    [activePath, schedulePersist, writeFile],
  );

  const handleRunCommand = useCallback(async () => {
    const trimmed = command.trim();
    if (!trimmed) return;
    await run(trimmed);
  }, [command, run]);

  if (ide.files.length === 0) {
    return (
      <section className="rounded-2xl border border-dashed border-border/60 p-4 text-xs leading-5 text-muted-foreground">
        Песочница пуста: в памяти вкладки нет исходников и в браузере нет снимка проекта. Открой
        папку проекта кнопкой «Открыть папку» в шапке воркспейса (Chrome или Edge) или загрузи
        проект заново — правки сохраняются снимком в localStorage.
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-border/60">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 bg-muted/40 px-4 py-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">Песочница · {projectName}</p>
          <p className="text-[11px] leading-4 text-muted-foreground">
            {ide.files.length} файлов в виртуальной ФС · сборка идёт в браузере
            {ide.status.isRunning ? " · предпросмотр активен" : ""}
          </p>
          <p className="text-[11px] leading-4 text-muted-foreground">
            {ide.folderName ? `папка «${ide.folderName}»` : "папка не подключена"}
            {ide.snapshotInfo
              ? ` · снимок: ${ide.snapshotInfo.files} файлов${
                  ide.snapshotInfo.saved ? "" : " (не сохраняется)"
                }`
              : " · снимка ещё нет"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void ide.reset()}
            disabled={ide.isBuilding}
            title="Очистить виртуальную ФС и снимок в браузере"
          >
            Очистить
          </Button>
          <Button size="sm" onClick={() => void buildPreview()} disabled={ide.isBuilding}>
            {ide.isBuilding ? "Собираю…" : "Собрать и запустить"}
          </Button>
        </div>
      </header>

      {ide.status.error ? (
        <p className="border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs leading-5 text-destructive">
          {ide.status.error}
        </p>
      ) : null}

      <div className="grid gap-4 p-4 lg:grid-cols-[13rem_minmax(0,1fr)_minmax(0,20rem)]">
        <nav aria-label="Файлы виртуальной ФС" className="max-h-72 overflow-auto lg:max-h-[30rem]">
          <ul className="space-y-0.5 font-mono text-[11px] leading-5">
            {ide.files.map((path) => (
              <li key={path}>
                <button
                  type="button"
                  onClick={() => setSelectedPath(path)}
                  className={cn(
                    "w-full truncate rounded-lg px-2 py-1 text-left transition-colors",
                    activePath === path
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  {path}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0">
          {activePath ? (
            <CodeEditor fileName={activePath} value={draft} onChange={handleDraftChange} />
          ) : (
            <div className="flex min-h-[22rem] items-center justify-center rounded-2xl border border-border/60 text-xs text-muted-foreground">
              Выберите файл
            </div>
          )}

          <div className="mt-3 rounded-2xl border border-border/60">
            <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-muted/40 px-3 py-2">
              <p className="font-mono text-[11px] text-muted-foreground">$</p>
              <input
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void handleRunCommand();
                }}
                aria-label="Команда терминала"
                spellCheck={false}
                className="min-w-0 flex-1 bg-transparent font-mono text-[11px] outline-none"
              />
              <Button variant="outline" size="sm" onClick={() => void handleRunCommand()}>
                Выполнить
              </Button>
            </div>

            <div className="flex flex-wrap gap-1.5 px-3 py-2">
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
              className="max-h-40 overflow-auto border-t border-border/40 px-3 py-2 font-mono text-[11px] leading-5 text-muted-foreground"
            >
              {ide.logs.length === 0 ? (
                <p>Терминал работает поверх виртуальной ФС: pwd, ls, cat, mkdir, touch, rm, echo.</p>
              ) : (
                ide.logs.map((line, index) => (
                  <p key={`${index}-${line.slice(0, 12)}`} className="whitespace-pre-wrap">
                    {line}
                  </p>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="min-w-0">
          <div className="flex items-center justify-between gap-2 pb-2">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Предпросмотр</p>
            {ide.preview ? (
              <button
                type="button"
                onClick={() => void buildPreview()}
                className="text-[11px] text-muted-foreground underline-offset-4 hover:underline"
              >
                обновить
              </button>
            ) : null}
          </div>
          {ide.preview ? (
            <iframe
              srcDoc={ide.preview}
              title="Предпросмотр проекта"
              sandbox="allow-scripts"
              className="h-[26rem] w-full rounded-2xl border border-border/60 bg-white"
            />
          ) : (
            <div className="flex h-[26rem] items-center justify-center rounded-2xl border border-dashed border-border/60 p-4 text-center text-[11px] leading-5 text-muted-foreground">
              Собери проект кнопкой «Собрать и запустить». Точка входа — src/main.tsx или
              src/App.tsx, React подтягивается с esm.sh.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
