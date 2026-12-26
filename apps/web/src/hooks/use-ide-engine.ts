"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  ensureFolderPermission,
  isFolderAccessSupported,
  loadFolderHandle,
  pickWorkspaceFolder,
  readFolder,
  saveFolderHandle,
  writeFolder,
  type DirectoryHandleLike,
} from "@/lib/ide/folder-access";
import {
  buildSnapshot,
  clearProjectWorkspace,
  clearWorkspace,
  isWorkspacePath,
  loadProjectWorkspace,
  loadWorkspace,
  saveProjectWorkspace,
  saveWorkspace,
} from "@/lib/ide/persistence";
import { isProjectImportFormatPath } from "@/lib/core/formats";
import { downloadProjectZip } from "@/lib/ide/zip-export";
import type {
  CodeSageEngine,
  GitBranchInfo,
  GitCommitInfo,
  GitFileStatus,
} from "@/lib/ide/engine";
import type { ProjectSourceFile } from "@/lib/client/project-source";
import type { CodeSymbol } from "@/lib/ide/index/symbols";
import type { CommandResult, IdeStatus } from "@/lib/ide/types";

const IDLE_STATUS: IdeStatus = { isReady: false, isRunning: false, error: null };
/** Автосохранение файлов проекта: правки уходят в localStorage после паузы. */
const AUTO_PERSIST_DELAY_MS = 700;

export interface SnapshotInfo {
  savedAt: number;
  files: number;
  /** false — localStorage недоступен или переполнен: проект живёт только в памяти. */
  saved: boolean;
}

export interface BootstrapResult {
  /** Откуда взялись файлы: из сессии проекта, из снимка в браузере или ниоткуда. */
  source: "project" | "snapshot" | "empty";
  loaded: number;
  skipped: string[];
}

export interface FolderImportResult {
  name: string;
  loaded: number;
  skipped: number;
}

export interface FolderSaveResult {
  written: number;
  failed: number;
}

/** Всё содержимое виртуальной ФС парами «путь — содержимое» (без служебных каталогов). */
function dump(engine: CodeSageEngine): Array<[string, string]> {
  return engine
    .getAllFiles()
    .filter((path) => isWorkspacePath(path))
    .map((path) => [path, engine.readFileSync(path) ?? ""]);
}

/**
 * Мост между React и самописным движком IDE (VFS + esbuild-wasm).
 *
 * Кроме запуска кода хук отвечает за то, чтобы работа не пропадала: снимок в
 * localStorage, папка на диске через File System Access API и git-чекпоинты в
 * той же виртуальной ФС. Сам движок тянется динамическим импортом — 12 МБ wasm
 * не попадают в начальный бандл страницы.
 */
export function useIdeEngine(projectId?: string | null) {
  const engineRef = useRef<CodeSageEngine | null>(null);
  /** Единственный запуск движка: параллельные вызовы ждут один и тот же промис. */
  const enginePromiseRef = useRef<Promise<CodeSageEngine> | null>(null);
  const folderRef = useRef<DirectoryHandleLike | null>(null);
  const autoPersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [status, setStatus] = useState<IdeStatus>(IDLE_STATUS);
  const [files, setFiles] = useState<string[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const [isBuilding, setIsBuilding] = useState(false);
  const [snapshotInfo, setSnapshotInfo] = useState<SnapshotInfo | null>(null);
  const [folderName, setFolderName] = useState<string | null>(null);
  const [changes, setChanges] = useState<GitFileStatus[]>([]);
  const [commits, setCommits] = useState<GitCommitInfo[]>([]);
  const [branchInfo, setBranchInfo] = useState<GitBranchInfo>({
    current: "main",
    branches: ["main"],
  });
  /**
   * Номер изменения содержимого ФС. Редактор по нему понимает, что файл
   * изменился не его руками (например, применён дифф агента), и перечитывает буфер.
   */
  const [revision, setRevision] = useState(0);

  const appendLog = useCallback((line: string) => {
    setLogs((previous) => [...previous, line]);
  }, []);

  const ensureEngine = useCallback(async (): Promise<CodeSageEngine> => {
    if (engineRef.current) return engineRef.current;

    // Гонка реальна: bootstrap и refreshGit стартуют одновременно, и без общего
    // промиса создаются два движка — второй повторно инициализирует esbuild-wasm.
    if (!enginePromiseRef.current) {
      enginePromiseRef.current = (async () => {
        const { CodeSageEngine } = await import("@/lib/ide/engine");
        const engine = new CodeSageEngine(setStatus);
        engineRef.current = engine;
        await engine.init();
        return engine;
      })().catch((error: unknown) => {
        // Неудачный старт не залипает: следующая попытка создаст движок заново.
        enginePromiseRef.current = null;
        engineRef.current = null;
        throw error;
      });
    }

    return enginePromiseRef.current;
  }, []);

  const syncFiles = useCallback((engine: CodeSageEngine) => {
    // .git после чекпоинта тоже лежит в VFS, но в списке файлов ему не место.
    setFiles(engine.getAllFiles().filter((path) => isWorkspacePath(path)));
  }, []);

  // Папка, выбранная в прошлый раз, помнится в IndexedDB: разрешение спросим при записи.
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const handle = await loadFolderHandle();
      if (cancelled || !handle) return;
      folderRef.current = handle;
      setFolderName(handle.name);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Наполнение песочницы. Приоритет: снимок этого проекта → исходники,
   * импортированные в память вкладки → старый общий снимок (однократная
   * миграция). Исходники импорта важны только для нового проекта: иначе
   * возврат к уже отредактированному проекту затирал бы правки.
   */
  const bootstrap = useCallback(
    async (sources: readonly ProjectSourceFile[]): Promise<BootstrapResult> => {
      const engine = await ensureEngine();
      const persistEntries = (
        entries: Array<[string, string]>,
        savedAt: number,
      ): SnapshotInfo => {
        const { snapshot } = buildSnapshot(entries);
        const saved = projectId
          ? saveProjectWorkspace(projectId, snapshot)
          : saveWorkspace(snapshot);
        const info: SnapshotInfo = {
          savedAt: snapshot.savedAt || savedAt,
          files: Object.keys(snapshot.files).length,
          saved,
        };
        setSnapshotInfo(info);
        return info;
      };

      const projectSnapshot = projectId ? loadProjectWorkspace(projectId) : loadWorkspace();
      const projectEntries = projectSnapshot ? Object.entries(projectSnapshot.files) : [];

      if (projectSnapshot && projectEntries.length > 0) {
        for (const [path, content] of projectEntries) {
          await engine.writeFile(path, content);
        }
        syncFiles(engine);
        setRevision((value) => value + 1);
        setSnapshotInfo({
          savedAt: projectSnapshot.savedAt,
          files: projectEntries.length,
          saved: true,
        });
        appendLog(`Проект восстановлен из снимка: ${projectEntries.length} файлов`);
        return { source: "snapshot", loaded: projectEntries.length, skipped: [] };
      }

      if (sources.length > 0) {
        const entries: Array<[string, string]> = [];
        for (const file of sources) {
          await engine.writeFile(file.path, file.content);
          entries.push([file.path, file.content]);
        }
        syncFiles(engine);
        setRevision((value) => value + 1);
        persistEntries(entries, Date.now());
        appendLog(`Загружено файлов из проекта: ${sources.length}`);
        return { source: "project", loaded: sources.length, skipped: [] };
      }

      // Старый общий снимок: мигрируем в ключ проекта один раз, чтобы он не
      // «протёк» в другой проект при следующем открытии.
      if (projectId) {
        const legacy = loadWorkspace();
        const legacyEntries = legacy ? Object.entries(legacy.files) : [];
        if (legacy && legacyEntries.length > 0) {
          for (const [path, content] of legacyEntries) {
            await engine.writeFile(path, content);
          }
          syncFiles(engine);
          setRevision((value) => value + 1);
          persistEntries(legacyEntries, legacy.savedAt);
          clearWorkspace();
          appendLog(`Проект восстановлен из старого снимка: ${legacyEntries.length} файлов`);
          return { source: "snapshot", loaded: legacyEntries.length, skipped: [] };
        }
      }

      syncFiles(engine);
      setRevision((value) => value + 1);
      appendLog("Песочница пуста: исходников в памяти нет и снимка в браузере тоже.");
      return { source: "empty", loaded: 0, skipped: [] };
    },
    [appendLog, ensureEngine, projectId, syncFiles],
  );

  const cancelAutoPersist = useCallback(() => {
    if (!autoPersistTimerRef.current) return;
    clearTimeout(autoPersistTimerRef.current);
    autoPersistTimerRef.current = null;
  }, []);

  /**
   * Снимок в localStorage: файлы проекта живут под своим ключом, поэтому
   * переключение проектов не затирает предыдущий. `silent` — автосохранение
   * без записи в лог и без setState (в том числе при уходе со страницы).
   */
  const persistWith = useCallback(
    (reason: string, silent: boolean): SnapshotInfo | null => {
      const engine = engineRef.current;
      if (!engine) return null;

      const { snapshot, skipped } = buildSnapshot(dump(engine));
      const count = Object.keys(snapshot.files).length;
      const saved = projectId
        ? saveProjectWorkspace(projectId, snapshot)
        : saveWorkspace(snapshot);
      const info: SnapshotInfo = { savedAt: snapshot.savedAt, files: count, saved };

      if (!silent) {
        setSnapshotInfo(info);
        appendLog(
          saved
            ? `Снимок «${reason}»: ${count} файлов в браузере`
            : `Снимок «${reason}» не сохранился: localStorage недоступен или переполнен (${count} файлов только в памяти)`,
        );
        if (skipped.length > 0) {
          appendLog(`В снимок не вошли: ${skipped.slice(0, 5).join(", ")}`);
        }
      }

      return info;
    },
    [appendLog, projectId],
  );

  const persist = useCallback(
    (reason: string): SnapshotInfo | null => {
      cancelAutoPersist();
      return persistWith(reason, false);
    },
    [cancelAutoPersist, persistWith],
  );

  const scheduleAutoPersist = useCallback(() => {
    if (typeof window === "undefined") return;
    cancelAutoPersist();
    autoPersistTimerRef.current = setTimeout(() => {
      autoPersistTimerRef.current = null;
      persistWith("автосохранение", true);
    }, AUTO_PERSIST_DELAY_MS);
  }, [cancelAutoPersist, persistWith]);

  // Уход со страницы в пределах дебаунса не должен терять последнюю правку.
  useEffect(
    () => () => {
      if (!autoPersistTimerRef.current) return;
      clearTimeout(autoPersistTimerRef.current);
      autoPersistTimerRef.current = null;
      persistWith("уход со страницы", true);
    },
    [persistWith],
  );

  /** Импорт папки с диска: читаем только текст, служебные каталоги пропускаем. */
  const openFolder = useCallback(async (): Promise<FolderImportResult | null> => {
    if (!isFolderAccessSupported()) {
      appendLog(
        "Этот браузер не даёт доступ к папкам: нужен Chromium (Chrome, Edge, Яндекс Браузер) и https либо localhost. " +
          "Воркспейс работает и без этого — проект можно импортировать файлами.",
      );
      return null;
    }

    const handle = await pickWorkspaceFolder();
    if (!handle) {
      appendLog("Открытие папки отменено.");
      return null;
    }

    if (!(await ensureFolderPermission(handle, "readwrite"))) {
      appendLog("Браузер не выдал разрешение на запись в папку.");
      return null;
    }

    const { files: incoming, skipped } = await readFolder(handle);
    const entries = Object.entries(incoming);
    const engine = await ensureEngine();

    for (const [path, content] of entries) {
      await engine.writeFile(path, content);
    }

    syncFiles(engine);
    setRevision((value) => value + 1);
    folderRef.current = handle;
    setFolderName(handle.name);
    await saveFolderHandle(handle);

    appendLog(
      `Папка «${handle.name}»: загружено ${entries.length} файлов` +
        (skipped.length > 0 ? `, пропущено ${skipped.length}` : ""),
    );
    persist("Импорт папки");

    return { name: handle.name, loaded: entries.length, skipped: skipped.length };
  }, [appendLog, ensureEngine, persist, syncFiles]);

  /**
   * Запись правок обратно в папку.
   *
   * Если папка ещё не выбрана, а пользователь импортировал файлы или создал
   * проект с нуля, предлагаем выбрать её прямо сейчас: иначе «Записать в папку»
   * была бы навсегда выключена. Выбор идёт из обработчика клика, пока браузер
   * ещё считает жест пользовательским.
   */
  const saveFolder = useCallback(async (): Promise<FolderSaveResult | null> => {
    if (!isFolderAccessSupported()) {
      appendLog(
        "Запись в папку доступна в Chromium (Chrome, Edge, Яндекс Браузер) на https или localhost. " +
          "ZIP-выгрузка работает в любом браузере.",
      );
      return null;
    }

    let handle = folderRef.current;
    if (!handle) {
      handle = await pickWorkspaceFolder();
      if (!handle) {
        appendLog("Запись в папку отменена: папка не выбрана.");
        return null;
      }
      folderRef.current = handle;
      setFolderName(handle.name);
      await saveFolderHandle(handle);
    }

    if (!(await ensureFolderPermission(handle, "readwrite"))) {
      appendLog("Нет разрешения на запись — браузер спросит его при следующем сохранении.");
      return null;
    }

    const engine = await ensureEngine();
    const files = Object.fromEntries(
      dump(engine).filter(([path]) => isWorkspacePath(path) && isProjectImportFormatPath(path)),
    );
    const { written, failed } = await writeFolder(handle, files);

    appendLog(
      `Записано в «${handle.name}»: ${written.length} файлов` +
        (failed.length > 0 ? `, ошибок ${failed.length}: ${failed.slice(0, 3).join(", ")}` : ""),
    );

    return { written: written.length, failed: failed.length };
  }, [appendLog, ensureEngine]);

  /** ZIP-архив проекта: работает в любом браузере, секреты и служебные папки не попадают. */
  const exportZip = useCallback(
    async (projectName?: string): Promise<number> => {
      const engine = await ensureEngine();
      const files = Object.fromEntries(
        dump(engine).filter(([path]) => isWorkspacePath(path) && isProjectImportFormatPath(path)),
      );
      const count = downloadProjectZip(projectName ?? folderName ?? "codesage", files);
      appendLog(`ZIP готов: ${count} файлов скачано.`);
      return count;
    },
    [appendLog, ensureEngine, folderName],
  );

  const syncGit = useCallback(async (engine: CodeSageEngine) => {
    const [nextChanges, nextCommits, nextBranches] = await Promise.all([
      engine.gitChanges(),
      engine.gitCommits(),
      engine.gitBranches(),
    ]);
    setChanges(nextChanges);
    setCommits(nextCommits);
    setBranchInfo(nextBranches);
  }, []);

  /**
   * Синхронизация после внешней записи в движок (живой патч агента, create_file,
   * команда терминала): дерево файлов, редактор и git-панели обновляются сразу.
   */
  const syncEngine = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;

    syncFiles(engine);
    setRevision((value) => value + 1);
    void syncGit(engine);
    scheduleAutoPersist();
  }, [scheduleAutoPersist, syncFiles, syncGit]);

  const refreshGit = useCallback(async () => {
    const engine = await ensureEngine();
    await syncGit(engine);
  }, [ensureEngine, syncGit]);

  /** Git-чекпоинт: коммит в виртуальной ФС песочницы, а не в чужом репозитории. */
  const checkpoint = useCallback(
    async (message: string): Promise<CommandResult> => {
      const engine = await ensureEngine();
      const result = await engine.gitCommit(message);
      appendLog(`git: ${result.output}`);
      await syncGit(engine);
      persist("чекпоинт");
      return result;
    },
    [appendLog, ensureEngine, persist, syncGit],
  );

  /**
   * Авточекпоинт: вызывается перед работой агента и применением диффа.
   * Если каталог грязный — коммитит, если чистый — точкой отката остаётся HEAD.
   */
  const autoCheckpoint = useCallback(
    async (message: string): Promise<CommandResult> => {
      const engine = await ensureEngine();
      const result = await engine.gitCheckpoint(message);
      appendLog(`git: ${result.output}`);
      await syncGit(engine);
      persist("авточекпоинт");
      return result;
    },
    [appendLog, ensureEngine, persist, syncGit],
  );

  /** Создание ветки от HEAD; ветке нужен хотя бы один коммит. */
  const createBranch = useCallback(
    async (name: string): Promise<CommandResult> => {
      const engine = await ensureEngine();
      const result = await engine.gitCreateBranch(name);
      appendLog(`git: ${result.output}`);
      if (result.exitCode === 0) {
        await syncGit(engine);
        persist("новая ветка");
      }
      return result;
    },
    [appendLog, ensureEngine, persist, syncGit],
  );

  /** Переключение ветки: только на чистом дереве, иначе просим чекпоинт. */
  const switchBranch = useCallback(
    async (name: string): Promise<CommandResult> => {
      const engine = await ensureEngine();
      const result = await engine.gitCheckoutBranch(name);
      appendLog(`git: ${result.output}`);
      if (result.exitCode === 0) {
        syncFiles(engine);
        setRevision((value) => value + 1);
        await syncGit(engine);
        persist("переключение ветки");
      } else {
        await syncGit(engine);
      }
      return result;
    },
    [appendLog, ensureEngine, persist, syncFiles, syncGit],
  );

  /** Откат к чекпоинту: файлы возвращаются, добавленные после него — удаляются. */
  const rollbackCheckpoint = useCallback(
    async (oid: string): Promise<CommandResult> => {
      const engine = await ensureEngine();
      const result = await engine.gitRestore(oid);
      appendLog(`git: ${result.output}`);
      syncFiles(engine);
      setRevision((value) => value + 1);
      await syncGit(engine);
      persist("откат чекпоинта");
      return result;
    },
    [appendLog, ensureEngine, persist, syncFiles, syncGit],
  );

  const getEngine = useCallback(() => ensureEngine(), [ensureEngine]);

  /**
   * Мост к живому предпросмотру для DOM-агента. Пробу ставит воркспейс, когда
   * iframe готов: движок не должен знать про React и `contentWindow`.
   */
  const setDomProbe = useCallback(
    async (probe: ((device?: 'desktop' | 'mobile') => Promise<string | null>) | null) => {
      const engine = await ensureEngine();
      engine.setDomProbe(probe);
    },
    [ensureEngine],
  );

  /**
   * Открытие панели предпросмотра по требованию агента: движок просит
   * воркспейс показать iframe, если инструмент `browser_snapshot` не нашёл мост.
   */
  const setPreviewOpener = useCallback(
    async (opener: (() => Promise<boolean>) | null) => {
      const engine = await ensureEngine();
      engine.setPreviewOpener(opener);
    },
    [ensureEngine],
  );

  /** Показать последний собранный HTML без повторной сборки. */
  const showLastPreview = useCallback(async (): Promise<boolean> => {
    const engine = await ensureEngine();
    const html = engine.getLastPreviewHtml();
    if (!html) return false;
    setPreview(html);
    return true;
  }, [ensureEngine]);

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
      setRevision((value) => value + 1);
      scheduleAutoPersist();
    },
    [ensureEngine, scheduleAutoPersist, syncFiles],
  );

  /** Переименование файла из проводника: VFS и git-панели обновляются сразу. */
  const renameFile = useCallback(
    async (from: string, to: string): Promise<CommandResult> => {
      const engine = await ensureEngine();
      const result = await engine.renameFile(from, to);
      appendLog(`Файлы: ${result.output}`);
      if (result.exitCode === 0) {
        syncFiles(engine);
        setRevision((value) => value + 1);
        await syncGit(engine);
        persist("переименование файла");
      }
      return result;
    },
    [appendLog, ensureEngine, persist, syncFiles, syncGit],
  );

  /** Удаление файла из проводника: агенту этот инструмент по-прежнему недоступен. */
  const deleteFile = useCallback(
    async (path: string): Promise<CommandResult> => {
      const engine = await ensureEngine();
      const result = await engine.deleteFile(path);
      appendLog(`Файлы: ${result.output}`);
      if (result.exitCode === 0) {
        syncFiles(engine);
        setRevision((value) => value + 1);
        await syncGit(engine);
        persist("удаление файла");
      }
      return result;
    },
    [appendLog, ensureEngine, persist, syncFiles, syncGit],
  );

  /** Определения символов для F12: тот же индекс, что у find_symbol, но без текста. */
  const findSymbols = useCallback(
    async (query: string): Promise<CodeSymbol[]> => {
      const engine = await ensureEngine();
      return engine.findSymbols(query);
    },
    [ensureEngine],
  );

  const run = useCallback(
    async (command: string): Promise<CommandResult> => {
      const engine = await ensureEngine();
      const result = await engine.runCommand(command);
      appendLog(`$ ${command}\n${result.output}`);
      syncFiles(engine);
      setRevision((value) => value + 1);
      scheduleAutoPersist();
      return result;
    },
    [appendLog, ensureEngine, scheduleAutoPersist, syncFiles],
  );

  const buildPreview = useCallback(async (): Promise<string | null> => {
    setIsBuilding(true);
    appendLog("Собираю проект в браузере (esbuild-wasm)…");
    try {
      const engine = await ensureEngine();
      const html = await engine.getPreviewHtml();
      if (html) {
        setPreview(html);
        appendLog("Готово: предпросмотр обновлён.");
        return html;
      }
      appendLog(`Ошибка сборки: ${engine.getStatus().error ?? "неизвестная причина"}`);
      return null;
    } catch (error: unknown) {
      appendLog(`Ошибка сборки: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    } finally {
      setIsBuilding(false);
    }
  }, [appendLog, ensureEngine]);

  /** Сброс песочницы: виртуальная ФС и снимок чисты, папка на диске остаётся подключённой. */
  const reset = useCallback(() => {
    cancelAutoPersist();
    engineRef.current = null;
    if (projectId) clearProjectWorkspace(projectId);
    clearWorkspace();
    setStatus(IDLE_STATUS);
    setFiles([]);
    setLogs([]);
    setPreview(null);
    setSnapshotInfo(null);
    setChanges([]);
    setCommits([]);
    setBranchInfo({ current: "main", branches: ["main"] });
    setRevision(0);
  }, [cancelAutoPersist, projectId]);

  return {
    status,
    files,
    logs,
    preview,
    isBuilding,
    snapshotInfo,
    folderName,
    changes,
    commits,
    branchInfo,
    revision,
    bootstrap,
    persist,
    openFolder,
    saveFolder,
    exportZip,
    checkpoint,
    autoCheckpoint,
    createBranch,
    switchBranch,
    rollbackCheckpoint,
    syncEngine,
    refreshGit,
    getEngine,
    setDomProbe,
    setPreviewOpener,
    showLastPreview,
    readFile,
    writeFile,
    renameFile,
    deleteFile,
    findSymbols,
    run,
    buildPreview,
    reset,
    appendLog,
  };
}

export type IdeEngineApi = ReturnType<typeof useIdeEngine>;

