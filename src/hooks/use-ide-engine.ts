"use client";

import { useCallback, useRef, useState } from "react";

import type { CodeSageEngine } from "@/lib/ide/engine";
import type { ProjectSourceFile } from "@/lib/client/project-source";
import type { CommandResult, IdeStatus } from "@/lib/ide/types";

const IDLE_STATUS: IdeStatus = { isReady: false, isRunning: false, error: null };

/**
 * Мост между React и самописным движком IDE (VFS + esbuild-wasm).
 *
 * Движок тянется динамическим импортом: 12 МБ wasm и код сборщика не попадают
 * в начальный бандл страницы, пока пользователь не откроет песочницу.
 */
export function useIdeEngine() {
  const engineRef = useRef<CodeSageEngine | null>(null);
  const [status, setStatus] = useState<IdeStatus>(IDLE_STATUS);
  const [files, setFiles] = useState<string[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const [isBuilding, setIsBuilding] = useState(false);

  const appendLog = useCallback((line: string) => {
    setLogs((previous) => [...previous, line]);
  }, []);

  const ensureEngine = useCallback(async (): Promise<CodeSageEngine> => {
    if (engineRef.current) return engineRef.current;

    const { CodeSageEngine } = await import("@/lib/ide/engine");
    const engine = new CodeSageEngine(setStatus);
    engineRef.current = engine;
    await engine.init();
    return engine;
  }, []);

  const syncFiles = useCallback((engine: CodeSageEngine) => {
    setFiles(engine.getAllFiles());
  }, []);

  const loadFiles = useCallback(
    async (incoming: readonly ProjectSourceFile[]) => {
      const engine = await ensureEngine();
      for (const file of incoming) {
        await engine.writeFile(file.path, file.content);
      }
      syncFiles(engine);
      appendLog(`Загружено файлов в песочницу: ${incoming.length}`);
    },
    [appendLog, ensureEngine, syncFiles],
  );

  const readFile = useCallback(
    async (path: string): Promise<string> => {
      const engine = await ensureEngine();
      return engine.readFileSync(path) ?? "";
    },
    [ensureEngine],
  );

  const writeFile = useCallback(
    async (path: string, content: string) => {
      const engine = await ensureEngine();
      await engine.writeFile(path, content);
      syncFiles(engine);
    },
    [ensureEngine, syncFiles],
  );

  const run = useCallback(
    async (command: string): Promise<CommandResult> => {
      const engine = await ensureEngine();
      const result = await engine.runCommand(command);
      appendLog(`$ ${command}\n${result.output}`);
      syncFiles(engine);
      return result;
    },
    [appendLog, ensureEngine, syncFiles],
  );

  const buildPreview = useCallback(async () => {
    setIsBuilding(true);
    appendLog("Собираю проект в браузере (esbuild-wasm)…");
    try {
      const engine = await ensureEngine();
      const html = await engine.getPreviewHtml();
      if (html) {
        setPreview(html);
        appendLog("Готово: предпросмотр обновлён.");
      } else {
        appendLog(`Ошибка сборки: ${engine.getStatus().error ?? "неизвестная причина"}`);
      }
    } catch (error: unknown) {
      appendLog(`Ошибка сборки: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setIsBuilding(false);
    }
  }, [appendLog, ensureEngine]);

  const reset = useCallback(() => {
    engineRef.current = null;
    setStatus(IDLE_STATUS);
    setFiles([]);
    setLogs([]);
    setPreview(null);
  }, []);

  return {
    status,
    files,
    logs,
    preview,
    isBuilding,
    loadFiles,
    readFile,
    writeFile,
    run,
    buildPreview,
    reset,
    appendLog,
  };
}
