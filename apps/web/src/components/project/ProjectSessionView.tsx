"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { AgentPanel } from "@/components/project/AgentPanel";
import { ChatTabs } from "@/components/project/ChatTabs";
import { GithubPanel } from "@/components/project/GithubPanel";
import { HistoryPanel } from "@/components/project/HistoryPanel";
import { MentorChat } from "@/components/project/MentorChat";
import { PlanCanvas } from "@/components/project/PlanCanvas";
import { PlanPanel } from "@/components/project/PlanPanel";
import { SkeletonPanel } from "@/components/project/SkeletonPanel";
import { UsageMeter } from "@/components/project/UsageMeter";
import { BudgetMeter } from "@/components/project/BudgetMeter";
import { Button } from "@/components/ui/button";
import { CommandPalette } from "@/components/workspace/CommandPalette";
import { EditorPane, type EditorReveal } from "@/components/workspace/EditorPane";
import { FileTreePane } from "@/components/workspace/FileTreePane";
import { GraphPanel } from "@/components/workspace/GraphPanel";
import { PreviewPane } from "@/components/workspace/PreviewPane";
import { ProjectSearchPanel } from "@/components/workspace/ProjectSearchPanel";
import { TerminalPane } from "@/components/workspace/TerminalPane";
import { WorkspaceLayout, type WorkspacePane } from "@/components/workspace/WorkspaceLayout";
import { MinimalWorkspace } from "@/components/workspace/MinimalWorkspace";
import { WorkspaceMenuBar } from "@/components/workspace/WorkspaceMenuBar";
import { useAgentChat } from "@/hooks/use-agent-chat";
import { useAssignmentMonitor } from "@/hooks/use-assignment-monitor";
import { useIdeEngine, type BootstrapResult } from "@/hooks/use-ide-engine";
import { useBrowserAgent } from "@/hooks/use-browser-agent";
import { useMentorChat } from "@/hooks/use-mentor-chat";
import { usePlan } from "@/hooks/use-plan";
import {
  getContourSnapshot,
  getServerContourSnapshot,
  saveContour,
  subscribeContour,
} from "@/lib/client/agent-session";
import { getAgentReportSnapshot } from "@/lib/client/agent-report";
import { defaultChatTab, type ChatTab } from "@/lib/client/chat-tab";
import { buildCommands, type Command } from "@/lib/client/commands";
import { closeEditorTab, openEditorTab } from "@/lib/client/editor-tabs";
import { filesLabel } from "@/lib/client/plural";
import { hydrateLearningProgress, recordCompletedStep } from "@/lib/client/progress";
import {
  cacheHitRate,
  estimateCostUsd,
  formatPercent,
  formatTokens,
  formatUsd,
} from "@/lib/client/usage";
import { refreshProjectSkeleton } from "@/lib/client/skeleton-refresh";
import {
  getAgentPlanSnapshot,
  getServerAgentPlanSnapshot,
  loadAgentPlan,
  subscribeAgentPlan,
} from "@/lib/client/agent-plan";
import {
  getServerWorkPlanSnapshot,
  getWorkPlanSnapshot,
  subscribeWorkPlan,
} from "@/lib/client/work-plan";
import {
  clearProjectSource,
  getProjectSource,
  getServerProjectSource,
  subscribeProjectSource,
} from "@/lib/client/project-source";
import {
  clearProjectSession,
  saveProjectSession,
  type ProjectSession,
} from "@/lib/client/session-storage";
import { resetLayout } from "@/lib/client/workspace-layout";
import {
  getServerWorkspaceModeSnapshot,
  getWorkspaceModeSnapshot,
  saveWorkspaceMode,
  subscribeWorkspaceMode,
} from "@/lib/client/workspace-mode";
import type { HiddenTestResult } from "@/lib/classes/test-results";
import { planProgressOf } from "@/lib/core/agent/planner";
import { CONTOURS, isTutorOnlyContext, type ContourId } from "@/lib/core/profiles";
import type { PlanStep } from "@/lib/core/types";
import { cn } from "@/lib/utils";

const SESSION_EXPIRED = /session not found/i;

const LEFT_TABS = [
  { id: "files", label: "Файлы" },
  { id: "graph", label: "Граф" },
] as const;

const TUTOR_TABS = [{ id: "plan", label: "План" }] as const;

const CENTER_TABS = [
  { id: "editor", label: "Редактор" },
  { id: "preview", label: "Предпросмотр" },
] as const;

type LeftTab = (typeof LEFT_TABS)[number]["id"] | (typeof TUTOR_TABS)[number]["id"];
type CenterTab = (typeof CENTER_TABS)[number]["id"];

/**
 * Активная сессия воркспейса: три панели (файлы и план / редактор / чат),
 * ресайз с сохранением раскладки, палитра команд `Cmd/Ctrl+K`.
 *
 * Движок один на всю страницу: им пользуются редактор, агент, история и шапка.
 * Монтируется с `key={sessionId}` — новая сессия даёт чистый чат и чистый план.
 */
export function ProjectSessionView({ session }: { session: ProjectSession }) {
  // Режим задания: квоту наставник не списывает (сервер её не считает), поэтому
  // шкалы токенов в панели нет — ни самой плашки, ни строки с расходом.
  const assignment = session.assignment;
  const chat = useMentorChat(session.sessionId, assignment?.id ?? null);
  const plan = usePlan(session.sessionId);
  const ide = useIdeEngine(session.sessionId);
  const { buildPreview, setDomProbe, setPreviewOpener, showLastPreview } = ide;
  const browserAgent = useBrowserAgent();
  // Анти-чит работает только в режиме задания и не блокирует действия.
  const assignmentMonitor = useAssignmentMonitor(Boolean(assignment));

  // null — вкладка ещё не выбрана руками: показываем режим, который задаёт контур.
  const [chatTabOverride, setChatTabOverride] = useState<ChatTab | null>(null);
  const [centerTab, setCenterTab] = useState<CenterTab>("editor");
  const [leftTab, setLeftTab] = useState<LeftTab>("files");
  const [pane, setPane] = useState<WorkspacePane>("chat");
  // Правая колонка полного режима: чат — главный, история и терминал — вкладки.
  const [rightTab, setRightTab] = useState<"chat" | "history" | "terminal">("chat");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [reveal, setReveal] = useState<EditorReveal | null>(null);
  const [boot, setBoot] = useState<BootstrapResult | null>(null);
  /** Свежий скелет для панели; агент фиксирует свой перед первым запросом. */
  const [liveSkeleton, setLiveSkeleton] = useState<string | null>(null);
  // В полном режиме проводник виден по умолчанию: его можно скрыть кнопкой «Файлы».
  const [leftVisible, setLeftVisible] = useState(true);
  // Канвас плана: открывается из меню и из шапки агента.
  const [planOpen, setPlanOpen] = useState(false);
  // Запрос агенту показать предпросмотр: в минимализме открывает правую вкладку.
  const [previewRequest, setPreviewRequest] = useState(0);
  // Принятая работа без права пересдачи блокирует кнопку до перезагрузки.
  const [submitLocked, setSubmitLocked] = useState(false);
  // Сдача задания: одна кнопка, но с честным статусом (ошибка/готово).
  const [submitState, setSubmitState] = useState<{
    busy: boolean;
    message: string | null;
    error: boolean;
    tests: HiddenTestResult[];
  }>({
    busy: false,
    message: null,
    error: false,
    tests: [],
  });

  // Контур — внешний стор: сохранённый выбор появляется после гидратации сам,
  // setState в эффекте здесь не нужен и запрещён правилами линтера.
  const contour = useSyncExternalStore(
    subscribeContour,
    getContourSnapshot,
    getServerContourSnapshot,
  );
  const workspaceMode = useSyncExternalStore(
    subscribeWorkspaceMode,
    getWorkspaceModeSnapshot,
    getServerWorkspaceModeSnapshot,
  );

  // Учебный контур и режим задания класса — территория наставника: вкладки
  // «Агент» там нет, а агентский чат выключен и на клиенте, и на сервере.
  const tutorOnly = isTutorOnlyContext({ contour, assignment: Boolean(assignment) });
  const leftTabs = tutorOnly ? [...LEFT_TABS, ...TUTOR_TABS] : LEFT_TABS;
  // Пока вкладку не выбрали руками, dev-контуры открываются на агенте, учебные — на наставнике.
  const chatTab = tutorOnly ? "mentor" : (chatTabOverride ?? defaultChatTab(contour));

  /**
   * Агент вызвал start_preview или browser_snapshot: показываем панель
   * предпросмотра. Последний собранный HTML берём из движка без повторной
   * сборки; если его ещё нет — собираем сами.
   */
  const openPreview = useCallback(async (): Promise<boolean> => {
    setPreviewRequest((value) => value + 1);
    setCenterTab("preview");
    setPane("code");
    if (await showLastPreview()) return true;
    const html = await buildPreview();
    return Boolean(html);
  }, [buildPreview, showLastPreview]);

  const handlePreviewReady = useCallback(() => {
    void openPreview();
  }, [openPreview]);

  // Агентский чат живёт на уровне страницы: переключение «Полный ↔ Минималистичный»
  // не теряет диалог, диффы и активный стрим.
  const agentChat = useAgentChat({
    ide,
    sessionId: session.sessionId,
    skeletonText: session.skeletonText,
    policyMd: session.policyMd,
    contour,
    step: plan.step,
    assignment: assignment
      ? {
          id: assignment.id,
          title: assignment.title,
          description: assignment.description,
          allowCreateFiles: assignment.allowCreateFiles,
          allowedPaths: assignment.allowedPaths,
        }
      : undefined,
    enabled: !tutorOnly,
    onPreviewReady: handlePreviewReady,
  });

  // План агента — тот же внешний стор, что читает канвас: кнопка показывает прогресс.
  const getWorkPlan = useCallback(
    () => getWorkPlanSnapshot(session.sessionId),
    [session.sessionId],
  );
  const workPlan = useSyncExternalStore(
    subscribeWorkPlan,
    getWorkPlan,
    getServerWorkPlanSnapshot,
  );
  const workPlanProgress = workPlan ? planProgressOf(workPlan) : null;

  // Общий план из KV — основной источник прогресса для кнопки и канваса.
  const getGlobalPlan = useCallback(
    () => getAgentPlanSnapshot(session.sessionId),
    [session.sessionId],
  );
  const globalPlan = useSyncExternalStore(
    subscribeAgentPlan,
    getGlobalPlan,
    getServerAgentPlanSnapshot,
  );
  const activePlanProgress = globalPlan?.progress ?? workPlanProgress;
  const planLabel = activePlanProgress
    ? `План ${activePlanProgress.done}/${activePlanProgress.total}`
    : "План";
  const mentorTotalTokens = chat.totals.promptTokens + chat.totals.completionTokens;

  useEffect(() => {
    if (tutorOnly) return;
    void loadAgentPlan(session.sessionId);
  }, [session.sessionId, tutorOnly]);

  // Исходники лежат в памяти вкладки, а не в снапшоте сессии: подписываемся на
  // внешний стор, чтобы SSR и клиент рисовали одно и то же без setState в эффекте.
  const sourceFiles = useSyncExternalStore(
    subscribeProjectSource,
    () => getProjectSource(session.sessionId),
    getServerProjectSource,
  );

  const {
    bootstrap,
    openFolder,
    saveFolder,
    checkpoint,
    autoCheckpoint,
    rollbackCheckpoint,
    refreshGit,
    reset,
    run,
  } = ide;
  const { readSnapshot } = browserAgent;

  // Мост к предпросмотру живёт в iframe. Открыватель нужен, чтобы
  // browser_snapshot мог сам показать панель и дождаться моста, а не отвечать
  // «предпросмотр не открыт» после start_preview.
  useEffect(() => {
    void setDomProbe(readSnapshot);
    void setPreviewOpener(openPreview);
    return () => {
      void setDomProbe(null);
      void setPreviewOpener(null);
    };
  }, [openPreview, readSnapshot, setDomProbe, setPreviewOpener]);

  // Песочницу наполняем один раз: исходники проекта важнее снимка, иначе — снимок.
  const bootstrappedRef = useRef(false);
  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    // Прогресс в БД догоняет локальный: шаг, закрытый прямо здесь,
    // синхронизируется, даже если панель маршрута не открывалась.
    hydrateLearningProgress();
    void bootstrap(sourceFiles).then(async (result) => {
      setBoot(result);
      // Импортированный или созданный проект сразу становится точкой отката:
      // первый авточекпоинт фиксирует стартовые файлы, дальше агент их не теряет.
      if (result.source === "project" && result.loaded > 0) {
        await autoCheckpoint("Начальное состояние проекта");
      }
    });
  }, [autoCheckpoint, bootstrap, sourceFiles]);

  // Скелет в панели обновляется по файлам с дебаунсом; cachePrefix агента не
  // трогаем, иначе каждая правка сбрасывала бы кэш промпта. Серверную сессию
  // обновляем с тем же sessionId, чтобы не плодить осиротевшие сессии.
  useEffect(() => {
    if (boot === null) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      void refreshProjectSkeleton({
        sessionId: session.sessionId,
        files: ide.files,
        readFile: ide.readFile,
        policyMd: session.policyMd,
      })
        .then((skeletonText) => {
          if (!cancelled && skeletonText) setLiveSkeleton(skeletonText);
        })
        .catch(() => undefined);
    }, 1500);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [boot, ide.files, ide.readFile, session.policyMd, session.sessionId]);

  // Активный файл: выбранный, пока он есть в ФС, иначе первый в списке.
  const activePath = useMemo(() => {
    if (selectedPath && ide.files.includes(selectedPath)) return selectedPath;
    return ide.files[0] ?? "";
  }, [ide.files, selectedPath]);

  const isBooting = boot === null;
  const { send } = chat;
  const { complete, refresh } = plan;

  const handleContourChange = useCallback((next: ContourId) => {
    // Смена контура возвращает вкладку к его основному режиму: в dev — агент,
    // в учебных — наставник. Ручной выбор живёт до следующей смены контура.
    setChatTabOverride(null);
    saveContour(next);
  }, []);

  const handleChatTabChange = useCallback(
    (next: ChatTab) => {
      if (next === "agent" && tutorOnly) return;
      setChatTabOverride(next);
    },
    [tutorOnly],
  );

  const handleSelectFile = useCallback((path: string) => {
    if (!path) {
      setSelectedPath(null);
      return;
    }
    openEditorTab(path);
    setSelectedPath(path);
    setCenterTab("editor");
    setPane("code");
  }, []);

  const handleReveal = useCallback(
    (path: string, line: number) => {
      openEditorTab(path);
      setSelectedPath(path);
      setCenterTab("editor");
      setPane("code");
      setReveal({ path, line, nonce: Date.now() });
    },
    [],
  );

  const handleCreateFile = useCallback(
    async (path: string) => {
      await ide.writeFile(path, "");
      handleSelectFile(path);
    },
    [handleSelectFile, ide],
  );

  const handleRenameFile = useCallback(
    async (from: string, to: string) => {
      const result = await ide.renameFile(from, to);
      if (result.exitCode !== 0) return;
      closeEditorTab(from);
      handleSelectFile(to);
    },
    [handleSelectFile, ide],
  );

  const handleDeleteFile = useCallback(
    async (path: string) => {
      const result = await ide.deleteFile(path);
      if (result.exitCode !== 0) return;
      closeEditorTab(path);
      if (activePath === path) setSelectedPath(null);
    },
    [activePath, ide],
  );

  const handleReset = useCallback(() => {
    clearProjectSource(session.sessionId);
    clearProjectSession();
  }, [session.sessionId]);

  const handleOpenFolder = useCallback(() => {
    void openFolder();
  }, [openFolder]);

  const handleSaveFolder = useCallback(() => {
    void saveFolder();
  }, [saveFolder]);

  const handleExportZip = useCallback(() => {
    void ide.exportZip(session.name);
  }, [ide, session.name]);

  const submissionLocked = submitLocked || assignment?.locked === true;

  // Сдача — снимок текущих файлов песочницы плюс отчёт: в режиме задания
  // агента нет, поэтому в отчёт идёт работа наставника (его диалог, токены и
  // уровень подсказки). Тесты исполняет сервер, клиент их не видит.
  const handleSubmit = useCallback(async () => {
    if (!assignment) return;

    setSubmitState({ busy: true, message: null, error: false, tests: [] });

    try {
      const files = await Promise.all(
        ide.files.map(async (path) => ({ path, content: await ide.readFile(path) })),
      );
      const report = getAgentReportSnapshot(session.sessionId);
      const payload = {
        plan: getWorkPlanSnapshot(session.sessionId),
        requests: report.requests,
        events: report.events,
        usage: report.usage,
        mentor: report.mentor,
        antiCheat: assignmentMonitor.getSummary(),
      };

      const response = await fetch(`/api/assignments/${assignment.id}/submission`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files, report: payload }),
      });
      const data = (await response.json()) as {
        error?: string;
        code?: string;
        passed?: boolean;
        status?: string;
        tests?: HiddenTestResult[];
      };

      if (!response.ok) {
        if (data.code === "locked") setSubmitLocked(true);
        setSubmitState({
          busy: false,
          message: data.error ?? "Не удалось сдать работу: попробуйте ещё раз.",
          error: true,
          tests: Array.isArray(data.tests) ? data.tests : [],
        });
        return;
      }

      const tests = Array.isArray(data.tests) ? data.tests : [];
      const passed = tests.filter((test) => test.status === "passed").length;
      const locked = assignment.allowMultipleSubmissions === false;
      if (locked) {
        setSubmitLocked(true);
        // Перезагрузка не должна снова включать кнопку: сервер всё равно
        // ответит 409, но честнее показать блокировку сразу.
        saveProjectSession({ ...session, assignment: { ...assignment, locked: true } });
      }

      setSubmitState({
        busy: false,
        message:
          tests.length > 0
            ? `Работа сдана: ${filesLabel(files.length)}, скрытые тесты ${passed}/${tests.length}.` +
              (locked ? " Повторная сдача запрещена преподавателем." : "")
            : `Работа сдана: ${filesLabel(files.length)}.` +
              (locked ? " Повторная сдача запрещена преподавателем." : " Повторная сдача перезапишет решение."),
        error: false,
        tests,
      });
    } catch {
      setSubmitState({
        busy: false,
        message: "Сеть недоступна: проверьте соединение.",
        error: true,
        tests: [],
      });
    }
  }, [assignment, assignmentMonitor, ide, session]);

  const handleBuild = useCallback(() => {
    setCenterTab("preview");
    setPane("code");
    void buildPreview();
  }, [buildPreview]);

  const handleShowPreview = useCallback(() => {
    setCenterTab("preview");
    setPane("code");
  }, []);

  const handleToggleLeft = useCallback(() => {
    setLeftVisible((visible) => !visible);
  }, []);

  const handleAskStep = useCallback(
    (target: PlanStep) => {
      void send(`Разберём шаг «${target.title}». ${target.instruction}`, target.id);
    },
    [send],
  );

  const handleCompleteStep = useCallback(
    (target: PlanStep) => {
      void (async () => {
        const outcome = await complete(target);
        if (!outcome) return;

        // XP пишем сразу: прогресс на /app не должен ждать перезагрузки.
        recordCompletedStep({ key: outcome.step?.key ?? target.key, xp: outcome.awardedXp });
        await refresh();
      })();
    },
    [complete, refresh],
  );

  // Команды палитры — данные: действия, контуры и файлы текущей песочницы.
  const commands = useMemo(
    () => buildCommands({ files: ide.files, contours: CONTOURS, allowAgent: !tutorOnly }),
    [ide.files, tutorOnly],
  );

  const handleCommand = useCallback(
    (command: Command) => {
      setPaletteOpen(false);

      if (command.id.startsWith("file:")) {
        handleSelectFile(command.id.slice("file:".length));
        return;
      }

      if (command.id.startsWith("contour:")) {
        const next = CONTOURS.find((item) => item.id === command.id.slice("contour:".length));
        if (next) saveContour(next.id);
        return;
      }

      switch (command.id) {
        case "build":
          handleBuild();
          break;
        case "checkpoint":
          void checkpoint("Чекпоинт из палитры команд");
          break;
        case "open-folder":
          handleOpenFolder();
          break;
        case "save-folder":
          handleSaveFolder();
          break;
        case "export-zip":
          handleExportZip();
          break;
        case "reset-sandbox":
          reset();
          break;
        case "pane-files":
          // Проводник скрыт по умолчанию: команда должна не только выбрать вкладку,
          // но и показать саму колонку.
          setLeftVisible(true);
          setPane("files");
          setLeftTab("files");
          break;
        case "pane-code":
          setPane("code");
          setCenterTab("editor");
          break;
        case "pane-preview":
          setPane("code");
          setCenterTab("preview");
          break;
        case "tab-mentor":
          handleChatTabChange("mentor");
          setPane("chat");
          break;
        case "tab-agent":
          if (tutorOnly) break;
          handleChatTabChange("agent");
          setPane("chat");
          break;
        case "layout-reset":
          resetLayout();
          break;
        default:
          break;
      }
    },
    [checkpoint, handleBuild, handleChatTabChange, handleExportZip, handleOpenFolder, handleSaveFolder, handleSelectFile, reset, tutorOnly],
  );

  // Cmd/Ctrl+K — палитра, Ctrl/Cmd+Shift+F — поиск по проекту.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key === "k" && !event.shiftKey) {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (key === "f" && event.shiftKey) {
        event.preventDefault();
        setSearchOpen(true);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const expired = SESSION_EXPIRED.test(chat.error ?? "") || SESSION_EXPIRED.test(plan.error ?? "");

  // Статус сборки объявляется словами, а не строкой в логе (role="status").
  const buildStatus = ide.isBuilding
    ? "Собираю предпросмотр…"
    : ide.status.error
      ? `Ошибка сборки: ${ide.status.error}`
      : ide.preview
        ? "Предпросмотр готов"
        : isBooting
          ? "Поднимаю движок (wasm)…"
          : "Предпросмотр не собран";

  // Общие для обоих режимов баннеры: задание, результаты тестов и истёкшая сессия.
  const sessionBanners = (
    <>
      {assignment ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/40 px-3 py-2">
          <p className="min-w-0 text-xs leading-5">
            Задание: <span className="font-medium">{assignment.title}</span> · {assignment.className} ·{" "}
            {assignment.allowCreateFiles ? "новые файлы разрешены" : "только существующие файлы"}
            {submissionLocked ? " · работа принята, пересдача запрещена" : ""}
          </p>
          <div className="flex min-w-0 items-center gap-3">
            {submitState.message ? (
              <span
                role="status"
                className={cn(
                  "min-w-0 truncate text-[11px]",
                  submitState.error ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {submitState.message}
              </span>
            ) : null}
            <Button
              size="sm"
              onClick={() => void handleSubmit()}
              disabled={submitState.busy || ide.files.length === 0 || submissionLocked}
            >
              {submissionLocked ? "Сдано" : submitState.busy ? "Сдаю…" : "Сдать задание"}
            </Button>
          </div>
        </div>
      ) : null}

      {submitState.tests.length > 0 ? (
        <ul className="mt-2 space-y-1 rounded-xl border border-border/60 px-3 py-2 text-[11px] leading-5">
          {submitState.tests.map((test) => (
            <li key={test.name} className="flex flex-wrap gap-2">
              <span
                className={cn(
                  "font-medium",
                  test.status === "passed" ? "text-foreground" : "text-destructive",
                )}
              >
                {test.status === "passed" ? "✓" : "✕"} {test.name}
              </span>
              {test.message ? <span className="text-muted-foreground">{test.message}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {expired ? (
        <div className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm leading-6 text-destructive">
          Сессия не найдена: сервер не смог восстановить проект из локального снапшота (его нет
          в localStorage этого браузера). Загрузи проект заново — скелет соберётся из тех же
          файлов.
        </div>
      ) : null}
    </>
  );

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col overflow-hidden",
        workspaceMode === "minimal" ? "h-dvh" : "h-[calc(100dvh-3rem)]",
      )}
    >
      {/* Заголовок страницы для скринридеров: в меню он живёт как подпись, не как h1. */}
      {workspaceMode === "full" ? <h1 className="sr-only">{session.name}</h1> : null}

      {workspaceMode === "minimal" ? (
        <MinimalWorkspace
          session={session}
          ide={ide}
          browserAgent={browserAgent}
          mentorChat={chat}
          agentChat={agentChat}
          chatTab={chatTab}
          onChatTabChange={handleChatTabChange}
          tutorOnly={tutorOnly}
          step={plan.step}
          attempt={chat.attempt}
          activePath={activePath}
          isBooting={isBooting}
          editorReadOnly={false}
          onSelectFile={handleSelectFile}
          onReveal={handleReveal}
          reveal={reveal}
          onOpenProjectSearch={() => setSearchOpen(true)}
          onCreateFile={handleCreateFile}
          onRenameFile={handleRenameFile}
          onDeleteFile={handleDeleteFile}
          onOpenPlan={() => setPlanOpen(true)}
          planLabel={planLabel}
          onOpenPalette={() => setPaletteOpen(true)}
          onResetSession={handleReset}
          onSwitchToFull={() => saveWorkspaceMode("full")}
          previewRequest={previewRequest}
          banner={sessionBanners}
        />
      ) : (
        <>

      <WorkspaceMenuBar
        contour={contour}
        onContourChange={handleContourChange}
        leftVisible={leftVisible}
        onToggleLeft={handleToggleLeft}
        onTogglePlan={() => setPlanOpen(true)}
        planLabel={planLabel}
        sessionName={session.name}
        sessionMeta={filesLabel(ide.files.length)}
        sessionTitle={`Сессия ${session.sessionId.slice(0, 8)} · ${filesLabel(ide.files.length)} · кеш-префикс ~${session.estimatedTokens} токенов · ${(session.totalBytes / 1024).toFixed(0)} КБ прочитано локально`}
        status={buildStatus}
        statusError={Boolean(ide.status.error)}
        isBuilding={ide.isBuilding}
        onBuild={handleBuild}
        onShowPreview={handleShowPreview}
        onOpenFolder={handleOpenFolder}
        onSaveFolder={handleSaveFolder}
        onExportZip={handleExportZip}
        canSaveFolder={ide.files.length > 0}
        folderName={ide.folderName}
        onCheckpoint={() => void checkpoint("Чекпоинт из меню")}
        onOpenPalette={() => setPaletteOpen(true)}
        onResetLayout={resetLayout}
        onReset={handleReset}
      />

      {sessionBanners}

      <WorkspaceLayout
        showLeft={leftVisible}
        mobilePane={leftVisible || pane !== "files" ? pane : "code"}
        onMobilePaneChange={setPane}
        files={
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div
              role="tablist"
              aria-label="Левая панель"
              className="flex items-center gap-1 rounded-xl border border-border/60 p-1"
            >
              {leftTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={leftTab === tab.id}
                  onClick={() => setLeftTab(tab.id)}
                  className={cn(
                    "flex-1 rounded-lg px-2 py-1 text-xs transition-colors",
                    leftTab === tab.id
                      ? "bg-foreground font-medium text-background"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {(!tutorOnly && leftTab === "plan" ? "files" : leftTab) === "files" ? (
              <FileTreePane
                files={ide.files}
                activePath={activePath}
                changes={ide.changes}
                isBooting={isBooting}
                onSelect={handleSelectFile}
                onOpenFolder={handleOpenFolder}
                onOpenPalette={() => setPaletteOpen(true)}
                onCreateFile={handleCreateFile}
                onRenameFile={handleRenameFile}
                onDeleteFile={handleDeleteFile}
              />
            ) : (!tutorOnly && leftTab === "plan" ? "files" : leftTab) === "graph" ? (
              <GraphPanel
                files={ide.files}
                activePath={activePath}
                readFile={ide.readFile}
                onSelect={handleSelectFile}
              />
            ) : (
              <div className="flex flex-col gap-3">
                <PlanPanel
                  step={plan.step}
                  progress={plan.progress}
                  unit={plan.unit}
                  source={plan.source}
                  attempts={plan.attempts}
                  hintLevel={plan.hintLevel}
                  hint={plan.hint}
                  completed={plan.completed}
                  isLoading={plan.isLoading}
                  error={plan.error}
                  onRefresh={() => void plan.refresh()}
                  onComplete={handleCompleteStep}
                  onAsk={handleAskStep}
                />
                <SkeletonPanel
                  skeletonText={liveSkeleton ?? session.skeletonText}
                  masks={session.masks}
                  policyMd={session.policyMd}
                  estimatedTokens={session.estimatedTokens}
                />
              </div>
            )}
          </div>
        }

        code={
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/60 px-2 py-1.5">
              <div
                role="tablist"
                aria-label="Центральная панель"
                className="flex items-center gap-1"
              >
                {CENTER_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={centerTab === tab.id}
                    onClick={() => setCenterTab(tab.id)}
                    className={cn(
                      "rounded-lg px-2.5 py-1 text-xs transition-colors",
                      centerTab === tab.id
                        ? "bg-muted font-medium text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex min-w-0 items-center gap-2">
                {ide.preview ? (
                  <span className="hidden truncate text-[11px] text-muted-foreground sm:block">
                    предпросмотр готов
                  </span>
                ) : null}
                <Button size="sm" onClick={handleBuild} disabled={ide.isBuilding}>
                  {ide.isBuilding ? "Собираю…" : "Собрать"}
                </Button>
              </div>
            </div>

            {centerTab === "editor" ? (
              <EditorPane
                ide={ide}
                activePath={activePath}
                isBooting={isBooting}
                readOnly={false}
                onSelectFile={handleSelectFile}
                onReveal={handleReveal}
                reveal={reveal}
                onOpenProjectSearch={() => setSearchOpen(true)}
              />
            ) : (
              <PreviewPane
                preview={ide.preview}
                isBuilding={ide.isBuilding}
                onBuild={handleBuild}
                agent={browserAgent}
                scenarioEnabled={!tutorOnly}
              />
            )}

          </div>
        }
        chat={
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
            <div
              role="tablist"
              aria-label="Правая панель"
              className="flex shrink-0 items-center gap-1 rounded-xl border border-border/60 p-1"
            >
              {(
                [
                  { id: "chat", label: "Чат" },
                  { id: "history", label: "Изменения" },
                  { id: "terminal", label: "Терминал" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={rightTab === tab.id}
                  onClick={() => setRightTab(tab.id)}
                  className={cn(
                    "flex-1 rounded-lg px-2 py-1 text-xs transition-colors",
                    rightTab === tab.id
                      ? "bg-foreground font-medium text-background"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {rightTab === "history" ? (
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
                <HistoryPanel
                  changes={ide.changes}
                  commits={ide.commits}
                  onCheckpoint={checkpoint}
                  onRollback={rollbackCheckpoint}
                  onRefresh={refreshGit}
                />
                <GithubPanel
                  files={ide.files}
                  readFile={ide.readFile}
                  writeFile={ide.writeFile}
                  deleteFile={ide.deleteFile}
                  autoCheckpoint={autoCheckpoint}
                  refreshGit={refreshGit}
                  sessionId={session.sessionId}
                />
              </div>
            ) : rightTab === "terminal" ? (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <TerminalPane logs={ide.logs} onRun={run} defaultOpen />
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
                <ChatTabs
                  active={chatTab}
                  onChange={handleChatTabChange}
                  allowAgent={!tutorOnly}
                  mentorBadge={chat.messages.length > 0 ? String(chat.messages.length) : null}
                />

                {chatTab === "mentor" ? (
                  <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
                    {tutorOnly ? (
                      <p className="shrink-0 rounded-xl border border-border/60 bg-muted/40 px-3 py-2 text-[11px] leading-5 text-muted-foreground">
                        Учебный режим: доступен только наставник. Патчи и SEARCH/REPLACE не
                        применяются автоматически — готовый код наставник покажет текстом, его можно
                        скопировать.
                      </p>
                    ) : defaultChatTab(contour) === "agent" ? (
                      <p className="shrink-0 rounded-xl border border-border/60 bg-muted/40 px-3 py-2 text-[11px] leading-5 text-muted-foreground">
                        «Наставник» объясняет и задаёт вопросы, но не пишет код. Готовую фичу
                        делает вкладка «Агент» — она умеет менять файлы и выдавать диффы.
                      </p>
                    ) : null}
                    <MentorChat
                      messages={chat.messages}
                      isStreaming={chat.isStreaming}
                      error={chat.error}
                      step={plan.step}
                      attempt={chat.attempt}
                      onSend={(message, stepId) => void send(message, stepId)}
                      onStop={chat.stop}
                      onNewChat={chat.reset}
                    />
                    {!assignment ? (
                      <BudgetMeter
                        budget={chat.budget}
                        note="Квота общая с агентом."
                        className="shrink-0"
                      />
                    ) : null}
                    {!assignment && chat.usageLog.length > 0 ? (
                      <details className="shrink-0 px-1 pb-1 text-[11px] text-muted-foreground">
                        <summary className="cursor-pointer font-mono">
                          Токены {formatTokens(mentorTotalTokens)} · кэш{" "}
                          {formatPercent(cacheHitRate(chat.totals))} ·{" "}
                          {formatUsd(estimateCostUsd(chat.totals))}
                        </summary>
                        <div className="mt-2">
                          <UsageMeter
                            totals={chat.totals}
                            usageLog={chat.usageLog}
                            isStreaming={chat.isStreaming}
                          />
                        </div>
                      </details>
                    ) : null}
                  </div>
                ) : (
                  <AgentPanel
                    chat={agentChat}
                    contour={contour}
                    step={plan.step}
                    onOpenChanges={() => setRightTab("history")}
                    assignment={
                      assignment
                        ? {
                            id: assignment.id,
                            title: assignment.title,
                            description: assignment.description,
                            allowCreateFiles: assignment.allowCreateFiles,
                            allowedPaths: assignment.allowedPaths,
                          }
                        : undefined
                    }
                  />
                )}
              </div>
            )}
          </div>
        }
      />
        </>
      )}

      {paletteOpen ? (
        <CommandPalette
          commands={commands}
          onClose={() => setPaletteOpen(false)}
          onRun={handleCommand}
        />
      ) : null}

      {planOpen ? (
        <PlanCanvas sessionId={session.sessionId} onClose={() => setPlanOpen(false)} />
      ) : null}

      {searchOpen ? (
        <ProjectSearchPanel
          files={ide.files}
          readFile={ide.readFile}
          writeFile={ide.writeFile}
          onReveal={handleReveal}
          onClose={() => setSearchOpen(false)}
        />
      ) : null}
    </div>
  );
}

