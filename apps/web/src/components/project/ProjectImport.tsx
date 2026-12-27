"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type InputHTMLAttributes } from "react";

import { ProjectCreateDialog } from "@/components/project/ProjectCreateDialog";
import { Button } from "@/components/ui/button";
import { useProjectAnalyze } from "@/hooks/use-project-analyze";
import { buildDemoProject } from "@/lib/client/demo-project";
import { setProjectSource } from "@/lib/client/project-source";
import { buildTemplateProject, type ProjectTemplateId } from "@/lib/client/project-templates";
import {
  collectFromDataTransfer,
  collectFromFileList,
  isSupportedPath,
  MAX_FILE_BYTES,
  MAX_FILES,
  PROJECT_IMPORT_EXTENSIONS,
  readProjectFiles,
  type PickedFile,
  type ProjectFile,
} from "@/lib/client/project-files";
import type { ProjectSession } from "@/lib/client/session-storage";
import { cn } from "@/lib/utils";

const DIRECTORY_INPUT_PROPS = {
  webkitdirectory: "",
  directory: "",
  multiple: true,
} as unknown as InputHTMLAttributes<HTMLInputElement>;

function guessProjectName(picked: PickedFile[]): string {
  const withFolder = picked.find((item) => item.path.includes("/"));
  if (!withFolder) return "Свой проект";
  const root = withFolder.path.split("/")[0];
  return root.length > 0 ? root : "Свой проект";
}

/**
 * В `/api/project/analyze` уходит только код. Стили, разметка и конфиги
 * остаются в песочнице: сервер их всё равно пропустит, а секреты из них
 * не должны покидать устройство.
 */
function codeOnly(files: readonly ProjectFile[]): ProjectFile[] {
  return files.filter((file) => isSupportedPath(file.path));
}

/** В сессии считаем весь воркспейс, а не только код, ушедший в скелет. */
function withWorkspaceSize(session: ProjectSession, files: readonly ProjectFile[]): ProjectSession {
  return {
    ...session,
    files: files.length,
    totalBytes: files.reduce((total, file) => total + file.content.length, 0),
  };
}

export function ProjectImport({ onSession }: { onSession: (session: ProjectSession) => void }) {
  const { isRunning, error, analyze, clearError } = useProjectAnalyze();

  const [ready, setReady] = useState<ProjectFile[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [projectName, setProjectName] = useState("Свой проект");
  const [policyMd, setPolicyMd] = useState("");
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const directoryInputRef = useRef<HTMLInputElement>(null);

  const isBusy = reading || isRunning;

  // `/projects` ведёт на `/project/new?create=1`: модалка шаблонов должна
  // открыться сразу. Query читаем на клиенте, чтобы страница осталась статической.
  // setState — в кадре, а не синхронно в эффекте: иначе React делает лишний
  // каскадный рендер до гидратации.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("create") !== "1") return;

    const frame = requestAnimationFrame(() => {
      clearError();
      setCreateOpen(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [clearError]);

  const handlePicked = useCallback(
    async (picked: PickedFile[]) => {
      if (picked.length === 0) return;

      clearError();
      setReading(true);
      setProgress({ done: 0, total: picked.length });

      try {
        const result = await readProjectFiles(picked, (done, total) => setProgress({ done, total }));
        setReady(result.files);
        setSkipped(result.skipped);
        setTotalBytes(result.totalBytes);
        setTruncated(result.truncated);
        setProjectName(guessProjectName(picked));
      } finally {
        setReading(false);
        setProgress(null);
      }
    },
    [clearError],
  );

  const handleDrop = useCallback(
    async (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragActive(false);
      await handlePicked(await collectFromDataTransfer(event.dataTransfer));
    },
    [handlePicked],
  );

  const handleInputChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const picked = collectFromFileList(event.target.files);
      event.target.value = "";
      await handlePicked(picked);
    },
    [handlePicked],
  );

  const handleAnalyze = useCallback(async () => {
    if (ready.length === 0) return;

    const analyzed = await analyze(codeOnly(ready), projectName, policyMd.trim() || undefined);
    if (!analyzed) return;

    const session = withWorkspaceSize(analyzed, ready);
    // Исходники остаются в браузере: из них песочница поднимет виртуальную ФС.
    setProjectSource(session.sessionId, ready);
    onSession(session);
  }, [analyze, onSession, policyMd, projectName, ready]);

  const handleCreate = useCallback(
    async (templateId: ProjectTemplateId, name: string) => {
      const template = buildTemplateProject(templateId, name);
      const analyzed = await analyze(codeOnly(template.files), name, template.policyMd);
      if (!analyzed) return;

      const session = withWorkspaceSize(analyzed, template.files);
      setProjectSource(session.sessionId, template.files);
      setCreateOpen(false);
      onSession(session);
    },
    [analyze, onSession],
  );

  const handleDemo = useCallback(async () => {
    const demo = buildDemoProject();
    const analyzed = await analyze(codeOnly(demo.files), "Демо-проект", demo.policyMd);
    if (!analyzed) return;

    const session = withWorkspaceSize(analyzed, demo.files);
    setProjectSource(session.sessionId, demo.files);
    onSession(session);
  }, [analyze, onSession]);

  return (
    <div className="mx-auto w-full max-w-3xl">
      <p className="text-sm text-muted-foreground">Свой проект</p>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Загрузи код или начни с нуля</h1>
        <Button
          size="sm"
          onClick={() => {
            clearError();
            setCreateOpen(true);
          }}
          disabled={isBusy}
        >
          Создать с нуля
        </Button>
      </div>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
        Файлы читаются в браузере, секреты маскируются до отправки. Наверх уходит скелет: импорты,
        экспорты, сигнатуры функций. Тела функций остаются на устройстве. Новый проект создаётся
        из шаблона и проходит тот же анализ.
      </p>

      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={cn(
          "mt-8 rounded-3xl border border-dashed p-8 text-center transition-colors",
          dragActive ? "border-foreground bg-muted/40" : "border-border/70",
        )}
      >
        <p className="text-sm font-medium">Перетащи папку проекта сюда</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {PROJECT_IMPORT_EXTENSIONS.join(" / ")} · до {MAX_FILES} файлов · до{" "}
          {Math.round(MAX_FILE_BYTES / 1024)} КБ на файл
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground/80">
          node_modules, сборки, тулчейны и сгенерированные ассеты (public/monaco, public/wasm,
          public/esbuild) пропускаются. В песочницу попадают все текстовые файлы проекта, включая
          тесты и декларации; в анализ идёт только код.
        </p>

        <div className="mt-5 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button
            variant="outline"
            size="lg"
            className="h-10 px-5"
            disabled={isBusy}
            onClick={() => fileInputRef.current?.click()}
          >
            Выбрать файлы
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="h-10 px-5"
            disabled={isBusy}
            onClick={() => directoryInputRef.current?.click()}
          >
            Выбрать папку
          </Button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={PROJECT_IMPORT_EXTENSIONS.join(",")}
          className="hidden"
          onChange={handleInputChange}
        />
        <input
          ref={directoryInputRef}
          {...DIRECTORY_INPUT_PROPS}
          className="hidden"
          onChange={handleInputChange}
        />
      </div>

      {ready.length > 0 ? (
        <div className="mt-4 rounded-2xl border border-border/60 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-medium">
              {ready.length} файлов · {(totalBytes / 1024).toFixed(0)} КБ
            </p>
            <p className="text-xs text-muted-foreground">
              {skipped > 0 ? `пропущено: ${skipped} · ` : ""}
              {truncated ? "лимит сработал" : "готово к анализу"}
            </p>
          </div>
          <ul className="mt-3 max-h-40 space-y-1 overflow-auto pr-1 font-mono text-[11px] leading-5 text-muted-foreground">
            {ready.slice(0, 40).map((file) => (
              <li key={file.path}>{file.path}</li>
            ))}
          </ul>
          {ready.length > 40 ? (
            <p className="mt-2 text-[11px] text-muted-foreground">и ещё {ready.length - 40}…</p>
          ) : null}
        </div>
      ) : skipped > 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-border/60 p-4 text-xs leading-5 text-muted-foreground">
          Текстовых файлов воркспейса не нашлось — пропущено {skipped}. Секреты (.env),
          зависимости и сборки (node_modules, dist, .next, .turbo, target, coverage) не
          импортируются.
        </p>
      ) : null}

      <details className="mt-4 rounded-2xl border border-border/60 p-4">
        <summary className="cursor-pointer text-sm font-medium">
          Политика проекта (необязательно)
        </summary>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          Попадает в кэш-префикс и остаётся неизменной между запросами — именно поэтому кэш
          срабатывает.
        </p>
        <textarea
          value={policyMd}
          onChange={(event) => setPolicyMd(event.target.value)}
          rows={5}
          placeholder={"# Политика\n- не использовать any\n- все запросы к БД через repository"}
          className="mt-3 w-full rounded-xl border border-border/60 bg-background p-3 font-mono text-xs leading-5 outline-none focus-visible:border-ring"
        />
      </details>

      {progress ? (
        <p className="mt-4 text-xs text-muted-foreground">
          Читаю файлы: {progress.done} из {progress.total}
        </p>
      ) : null}

      {error ? (
        <p className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm leading-6 text-destructive">
          {error}
        </p>
      ) : null}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <Button
          size="lg"
          className="h-11 px-6"
          disabled={isBusy || ready.length === 0}
          onClick={handleAnalyze}
        >
          {isRunning ? "Анализирую…" : "Анализировать"}
        </Button>
        <Button
          variant="outline"
          size="lg"
          className="h-11 px-6"
          disabled={isBusy}
          onClick={handleDemo}
        >
          Демо-проект
        </Button>
      </div>

      <p className="mt-4 text-xs leading-5 text-muted-foreground">
        Демо содержит намеренные дефекты (N+1, забытый await, утечка таймера, мутация пропсов) и
        поддельные секреты — маскер их покажет, но реальных ключей там нет.
      </p>

      {/* Монтируем только на открытии: поля всегда начинаются с чистого состояния. */}
      {createOpen ? (
        <ProjectCreateDialog
          open
          busy={isRunning}
          error={error}
          onClose={() => setCreateOpen(false)}
          onCreate={handleCreate}
        />
      ) : null}
    </div>
  );
}
