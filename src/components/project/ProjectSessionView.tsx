"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { AgentPanel } from "@/components/project/AgentPanel";
import { ChatTabs, type ChatTab } from "@/components/project/ChatTabs";
import { ContourSelect } from "@/components/project/ContourSelect";
import { HistoryPanel } from "@/components/project/HistoryPanel";
import { MentorChat } from "@/components/project/MentorChat";
import { PlanPanel } from "@/components/project/PlanPanel";
import { SkeletonPanel } from "@/components/project/SkeletonPanel";
import { UsageMeter } from "@/components/project/UsageMeter";
import { Button } from "@/components/ui/button";
import { CommandPalette } from "@/components/workspace/CommandPalette";
import { EditorPane } from "@/components/workspace/EditorPane";
import { FileTreePane } from "@/components/workspace/FileTreePane";
import { PreviewPane } from "@/components/workspace/PreviewPane";
import { TerminalPane } from "@/components/workspace/TerminalPane";
import { WorkspaceLayout, type WorkspacePane } from "@/components/workspace/WorkspaceLayout";
import { useIdeEngine, type BootstrapResult } from "@/hooks/use-ide-engine";
import { useBrowserAgent } from "@/hooks/use-browser-agent";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useMentorChat } from "@/hooks/use-mentor-chat";
import { usePlan } from "@/hooks/use-plan";
import {
  getContourSnapshot,
  getServerContourSnapshot,
  saveContour,
  subscribeContour,
} from "@/lib/client/agent-session";
import { buildCommands, type Command } from "@/lib/client/commands";
import { recordCompletedStep } from "@/lib/client/progress";
import {
  clearProjectSource,
  getProjectSource,
  getServerProjectSource,
  subscribeProjectSource,
} from "@/lib/client/project-source";
import { clearProjectSession, type ProjectSession } from "@/lib/client/session-storage";
import { resetLayout } from "@/lib/client/workspace-layout";
import { CONTOURS, type ContourId } from "@/lib/core/profiles";
import type { PlanStep } from "@/lib/core/types";
import { cn } from "@/lib/utils";

const SESSION_EXPIRED = /session not found/i;

const LEFT_TABS = [
  { id: "files", label: "Файлы" },
  { id: "plan", label: "План" },
] as const;

const CENTER_TABS = [
  { id: "editor", label: "Редактор" },
  { id: "preview", label: "Предпросмотр" },
] as const;

type LeftTab = (typeof LEFT_TABS)[number]["id"];
type CenterTab = (typeof CENTER_TABS)[number]["id"];

/**
 * Активная сессия воркспейса: три панели (файлы и план / редактор / чат),
 * ресайз с сохранением раскладки, палитра команд `Cmd/Ctrl+K`.
 *
 * Движок один на всю страницу: им пользуются редактор, агент, история и шапка.
 * Монтируется с `key={sessionId}` — новая сессия даёт чистый чат и чистый план.
 */
export function ProjectSessionView({ session }: { session: ProjectSession }) {
  const chat = useMentorChat(session.sessionId);
  const plan = usePlan(session.sessionId);
  const ide = useIdeEngine();
  const browserAgent = useBrowserAgent();

  const [chatTab, setChatTab] = useState<ChatTab>("mentor");
  const [centerTab, setCenterTab] = useState<CenterTab>("editor");
  const [leftTab, setLeftTab] = useState<LeftTab>("files");
  const [pane, setPane] = useState<WorkspacePane>("chat");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [boot, setBoot] = useState<BootstrapResult | null>(null);

  // Ниже lg редактор — только для чтения: об этом честно написано в панели.
  const isMobile = useMediaQuery("(max-width: 1023px)");

  // Контур — внешний стор: сохранённый выбор появляется после гидратации сам,
  // setState в эффекте здесь не нужен и запрещён правилами линтера.
  const contour = useSyncExternalStore(
    subscribeContour,
    getContourSnapshot,
    getServerContourSnapshot,
  );

  // Исходники лежат в памяти вкладки, а не в снапшоте сессии: подписываемся на
  // внешний стор, чтобы SSR и клиент рисовали одно и то же без setState в эффекте.
  const sourceFiles = useSyncExternalStore(
    subscribeProjectSource,
    () => getProjectSource(session.sessionId),
    getServerProjectSource,
  );

  const { bootstrap, openFolder, saveFolder, checkpoint, refreshGit, buildPreview, reset, run } = ide;
  const { readSnapshot } = browserAgent;
  const { setDomProbe } = ide;

  // Мост к предпросмотру живёт в iframe: пока панель предпросмотра закрыта,
  // проба возвращает null, и инструмент browser_snapshot честно об этом скажет.
  useEffect(() => {
    void setDomProbe(readSnapshot);
    return () => {
      void setDomProbe(null);
    };
  }, [readSnapshot, setDomProbe]);

  // Песочницу наполняем один раз: исходники проекта важнее снимка, иначе — снимок.
  const bootstrappedRef = useRef(false);
  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    void bootstrap(sourceFiles).then(setBoot);
  }, [bootstrap, sourceFiles]);

  // Активный файл: выбранный, пока он есть в ФС, иначе первый в списке.
  const activePath = useMemo(() => {
    if (selectedPath && ide.files.includes(selectedPath)) return selectedPath;
    return ide.files[0] ?? "";
  }, [ide.files, selectedPath]);

  const isBooting = boot === null;
  const { send } = chat;
  const { complete, refresh } = plan;

  const handleContourChange = useCallback((next: ContourId) => {
    saveContour(next);
  }, []);

  const handleSelectFile = useCallback((path: string) => {
    setSelectedPath(path);
    setCenterTab("editor");
    setPane("code");
  }, []);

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

  const handleBuild = useCallback(() => {
    setCenterTab("preview");
    setPane("code");
    void buildPreview();
  }, [buildPreview]);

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
  const commands = useMemo(() => buildCommands({ files: ide.files, contours: CONTOURS }), [ide.files]);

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
        case "reset-sandbox":
          reset();
          break;
        case "pane-files":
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
          setChatTab("mentor");
          setPane("chat");
          break;
        case "tab-agent":
          setChatTab("agent");
          setPane("chat");
          break;
        case "layout-reset":
          resetLayout();
          break;
        default:
          break;
      }
    },
    [checkpoint, handleBuild, handleOpenFolder, handleSaveFolder, handleSelectFile, reset],
  );

  // Cmd/Ctrl+K — один обработчик на страницу: палитра работает из любой панели.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      setPaletteOpen((open) => !open);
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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[11px] text-muted-foreground">
            сессия {session.sessionId.slice(0, 8)}
          </p>
          <h1 className="mt-2 truncate text-2xl font-semibold tracking-tight">{session.name}</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {session.files} файлов · префикс ~{session.estimatedTokens} токенов ·{" "}
            {(session.totalBytes / 1024).toFixed(0)} КБ прочитано локально
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <ContourSelect value={contour} onChange={handleContourChange} />
          <div className="flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {ide.folderName ? `папка «${ide.folderName}»` : "папка на диске"}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleOpenFolder}
                title="Открыть папку проекта на диске (Chromium: Chrome, Edge, Яндекс Браузер)"
              >
                Открыть папку
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleSaveFolder}
                disabled={!ide.folderName}
                title="Записать правки из песочницы обратно в папку"
              >
                Записать в папку
              </Button>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
              команды
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPaletteOpen(true)}
              title="Палитра команд (Ctrl+K)"
            >
              Палитра <span className="ml-1 font-mono text-[10px] opacity-60">⌘K</span>
            </Button>
          </div>
          <Button variant="outline" size="sm" onClick={handleReset}>
            Другой проект
          </Button>
        </div>
      </div>

      {expired ? (
        <div className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm leading-6 text-destructive">
          Сессия не найдена: сервер не смог восстановить проект из локального снапшота (его нет
          в localStorage этого браузера). Загрузи проект заново — скелет соберётся из тех же
          файлов.
        </div>
      ) : null}

      <WorkspaceLayout
        mobilePane={pane}
        onMobilePaneChange={setPane}
        files={
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div
              role="tablist"
              aria-label="Левая панель"
              className="flex items-center gap-1 rounded-xl border border-border/60 p-1"
            >
              {LEFT_TABS.map((tab) => (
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

            {leftTab === "files" ? (
              <FileTreePane
                files={ide.files}
                activePath={activePath}
                isBooting={isBooting}
                onSelect={handleSelectFile}
                onOpenFolder={handleOpenFolder}
                onOpenPalette={() => setPaletteOpen(true)}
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
                  skeletonText={session.skeletonText}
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
                <p
                  role="status"
                  aria-live="polite"
                  className={cn(
                    "truncate text-[11px] text-muted-foreground",
                    ide.status.error ? "text-destructive" : undefined,
                  )}
                >
                  {buildStatus}
                </p>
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
                readOnly={isMobile}
              />
            ) : (
              <PreviewPane
                preview={ide.preview}
                isBuilding={ide.isBuilding}
                onBuild={handleBuild}
                agent={browserAgent}
              />
            )}

            <TerminalPane logs={ide.logs} onRun={run} />
          </div>
        }
        chat={
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <ChatTabs
              active={chatTab}
              onChange={setChatTab}
              mentorBadge={chat.messages.length > 0 ? String(chat.messages.length) : null}
            />

            {chatTab === "mentor" ? (
              <>
                <MentorChat
                  messages={chat.messages}
                  isStreaming={chat.isStreaming}
                  error={chat.error}
                  step={plan.step}
                  attempt={chat.attempt}
                  onSend={(message, stepId) => void send(message, stepId)}
                  onStop={chat.stop}
                />
                <UsageMeter
                  totals={chat.totals}
                  usageLog={chat.usageLog}
                  isStreaming={chat.isStreaming}
                />
              </>
            ) : (
              <AgentPanel
                ide={ide}
                sessionId={session.sessionId}
                skeletonText={session.skeletonText}
                policyMd={session.policyMd}
                contour={contour}
                step={plan.step}
              />
            )}

            <HistoryPanel
              changes={ide.changes}
              commits={ide.commits}
              onCheckpoint={checkpoint}
              onRefresh={refreshGit}
            />
          </div>
        }
      />

      {paletteOpen ? (
        <CommandPalette
          commands={commands}
          onClose={() => setPaletteOpen(false)}
          onRun={handleCommand}
        />
      ) : null}
    </div>
  );
}

