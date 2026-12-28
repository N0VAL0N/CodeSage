"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Code2, GitBranch, Home as HomeIcon, ListChecks, Sparkles, Zap } from "lucide-react";

import { ChatMessages, type ChatItem } from "@/components/chat/ChatMessages";
import { DiffCard } from "@/components/project/DiffCard";
import { GithubPanel } from "@/components/project/GithubPanel";
import { ToolApprovalList } from "@/components/project/ToolApprovalList";
import { MinimalComposer } from "@/components/workspace/MinimalComposer";
import { MinimalEditorDock } from "@/components/workspace/MinimalEditorDock";
import { PreviewPane } from "@/components/workspace/PreviewPane";
import { TerminalPane } from "@/components/workspace/TerminalPane";
import type { AgentChatApi } from "@/hooks/use-agent-chat";
import type { BrowserAgentApi } from "@/hooks/use-browser-agent";
import type { IdeEngineApi } from "@/hooks/use-ide-engine";
import type { ChatMessage, MentorAttempt, MentorChatApi } from "@/hooks/use-mentor-chat";
import {
  getAgentSettingsSnapshot,
  getServerAgentSettingsSnapshot,
  saveAgentSettings,
  subscribeAgentSettings,
} from "@/lib/client/agent-settings";
import type { ChatTab } from "@/lib/client/chat-tab";
import type { ProjectSession } from "@/lib/client/session-storage";
import { filesLabel } from "@/lib/client/plural";
import { resetLayout } from "@/lib/client/workspace-layout";
import type { PlanStep } from "@/lib/core/types";
import type { GitFileStatus } from "@/lib/ide/engine";
import { cn } from "@/lib/utils";

type RightTab = "terminal" | "browser" | "changes";

const RIGHT_TABS: ReadonlyArray<{ id: RightTab; label: string }> = [
  { id: "terminal", label: "Терминал" },
  { id: "browser", label: "Браузер" },
  { id: "changes", label: "Изменения" },
];

const QUICK_ACTIONS: Record<
  "agent" | "mentor",
  ReadonlyArray<{ title: string; hint: string; prompt: string }>
> = {
  agent: [
    {
      title: "Разобрать проект",
      hint: "структура и первый шаг",
      prompt: "Разбери структуру проекта и предложи первый шаг.",
    },
    {
      title: "Найти баг",
      hint: "в активном файле",
      prompt: "Проверь активный файл на потенциальные баги и предложи минимальную правку.",
    },
    {
      title: "Обновить README",
      hint: "описание и запуск",
      prompt: "Обнови README: коротко опиши проект и как его запустить.",
    },
  ],
  mentor: [
    {
      title: "Объяснить файл",
      hint: "что он делает",
      prompt: "Объясни, что делает активный файл, и задай мне вопрос на понимание.",
    },
    {
      title: "С чего начать",
      hint: "план разбора",
      prompt: "С чего начать разбор проекта? Предложи первые шаги.",
    },
    {
      title: "Проверить решение",
      hint: "вопросы и подсказки",
      prompt: "Проверь моё решение и задай наводящий вопрос вместо готового ответа.",
    },
  ],
};

const STATE_MARK: Record<GitFileStatus["state"], string> = {
  added: "A",
  modified: "M",
  deleted: "D",
};

const STATE_CLASS: Record<GitFileStatus["state"], string> = {
  added: "border-success/40 text-success",
  modified: "border-border text-foreground",
  deleted: "border-destructive/40 text-destructive",
};

function toMentorItems(messages: ChatMessage[]): ChatItem[] {
  return messages.map((message) => ({
    id: message.id,
    role: message.role === "user" ? "user" : "assistant",
    author: message.role === "user" ? "ты" : "CodeSage",
    text: message.text,
    thinking: message.thinking,
    status: message.status,
  }));
}

function projectSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "project";
}

function splitChangePath(path: string): { name: string; dir: string } {
  const index = path.lastIndexOf("/");
  if (index === -1) return { name: path, dir: "." };
  return { name: path.slice(index + 1), dir: path.slice(0, index) || "." };
}

function formatChangeTime(timestamp?: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return "—";
  return new Date(timestamp).toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function RecentChanges({
  changes,
  onRefresh,
}: {
  changes: readonly GitFileStatus[];
  onRefresh: () => Promise<void>;
}) {
  return (
    <section>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">
          Недавние изменения <span className="text-muted-foreground">· Файлы</span>
        </h2>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="text-[11px] text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          обновить
        </button>
      </div>

      {changes.length === 0 ? (
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          Рабочий каталог чист: правки появятся здесь после работы агента или редактора.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-border/40">
          {changes.map((change) => {
            const { name, dir } = splitChangePath(change.path);
            return (
              <li key={change.path} className="flex items-start gap-2.5 py-2">
                <span
                  className={cn(
                    "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border font-mono text-[10px] font-semibold",
                    STATE_CLASS[change.state],
                  )}
                  title={change.state}
                >
                  {STATE_MARK[change.state]}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-xs text-foreground">{name}</p>
                  <p className="truncate font-mono text-[10px] text-muted-foreground" title={change.path}>
                    {dir}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                  {formatChangeTime(change.modifiedAt)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

interface MinimalWorkspaceProps {
  session: ProjectSession;
  ide: IdeEngineApi;
  browserAgent: BrowserAgentApi;
  mentorChat: MentorChatApi;
  agentChat: AgentChatApi;
  chatTab: ChatTab;
  onChatTabChange: (next: ChatTab) => void;
  tutorOnly: boolean;
  step: PlanStep | null;
  attempt?: MentorAttempt | null;
  activePath: string;
  isBooting: boolean;
  editorReadOnly: boolean;
  onSelectFile: (path: string) => void;
  onReveal?: (path: string, line: number) => void;
  reveal?: import("@/components/workspace/EditorPane").EditorReveal | null;
  onOpenProjectSearch?: () => void;
  onCreateFile?: (path: string) => void | Promise<unknown>;
  onRenameFile?: (from: string, to: string) => void | Promise<unknown>;
  onDeleteFile?: (path: string) => void | Promise<unknown>;
  onOpenPlan?: () => void;
  planLabel?: string;
  onOpenPalette: () => void;
  onResetSession: () => void;
  onSwitchToFull: () => void;
  /** Агент попросил показать предпросмотр — открываем правую вкладку «Браузер». */
  previewRequest?: number;
  banner?: ReactNode;
}

interface MinimalMenuItem {
  id: string;
  label: string;
  hint?: string;
  disabled?: boolean;
  onSelect: () => void;
}

interface MinimalMenu {
  id: string;
  label: string;
  items: MinimalMenuItem[];
}

/**
 * Минималистичный воркспейс: одна задача в центре, справа — терминал, браузер
 * и недавние изменения. Полный редактор остаётся в один клик по «Редактор».
 *
 * Компонент намеренно не рисует аватар или декоративные бейджи в углу: всё
 * место отдано задаче и панелям.
 */
export function MinimalWorkspace({
  session,
  ide,
  browserAgent,
  mentorChat,
  agentChat,
  chatTab,
  onChatTabChange,
  tutorOnly,
  step,
  attempt,
  activePath,
  isBooting,
  editorReadOnly,
  onSelectFile,
  onReveal,
  reveal,
  onOpenProjectSearch,
  onCreateFile,
  onRenameFile,
  onDeleteFile,
  onOpenPlan,
  planLabel,
  onOpenPalette,
  onResetSession,
  onSwitchToFull,
  previewRequest = 0,
  banner,
}: MinimalWorkspaceProps) {
  const {
    files,
    logs,
    preview,
    isBuilding,
    changes,
    folderName,
    run,
    buildPreview,
    refreshGit,
    readFile,
    writeFile,
    deleteFile,
    autoCheckpoint,
    openFolder,
    saveFolder,
    exportZip,
    checkpoint,
  } = ide;

  const agentSettings = useSyncExternalStore(
    subscribeAgentSettings,
    getAgentSettingsSnapshot,
    getServerAgentSettingsSnapshot,
  );
  const [panelOpen, setPanelOpen] = useState(true);
  const [editorOpen, setEditorOpen] = useState(false);
  const [rightTab, setRightTab] = useState<RightTab>("changes");
  // Номер preview-запроса, который пользователь уже увидел/закрыл руками.
  const [handledPreview, setHandledPreview] = useState(0);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<string[]>([]);
  const menuRef = useRef<HTMLElement>(null);

  useEffect(() => {
    void refreshGit();
  }, [refreshGit]);

  useEffect(() => {
    if (!openMenu) return;

    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpenMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenu(null);
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu]);

  const openRightTab = useCallback(
    (tab: RightTab) => {
      setRightTab(tab);
      setPanelOpen(true);
      setHandledPreview(previewRequest);
    },
    [previewRequest],
  );

  // Инструмент браузера попросил предпросмотр: показываем вкладку «Браузер»
  // без setState в эффекте — pending-запрос сам перекрывает ручной выбор.
  const previewRequested = previewRequest > handledPreview;
  const activeRightTab: RightTab = previewRequested ? "browser" : rightTab;
  const activePanelOpen = panelOpen || previewRequested;

  const isAgentMode = chatTab === "agent" && !tutorOnly;
  // В минималистичном воркспейсе агент доступен только в dev_solo; наставник
  // и режим задания автономность не включают.
  const autonomousActive = !tutorOnly && agentSettings.autonomous;
  const appliedFiles = new Set(
    agentChat.patches
      .filter((entry) => entry.status === "applied")
      .map((entry) => entry.view.filePath),
  ).size;
  const mentorItems = useMemo(() => toMentorItems(mentorChat.messages), [mentorChat.messages]);
  const items = isAgentMode ? agentChat.items : mentorItems;
  const activeStreaming = isAgentMode ? agentChat.isRunning : mentorChat.isStreaming;
  const activeError = isAgentMode ? agentChat.error : mentorChat.error;
  const hasMessages = items.length > 0;
  const projectPath = useMemo(
    () => `~/projects/${projectSlug(folderName ?? session.name)}`,
    [folderName, session.name],
  );

  const menus: MinimalMenu[] = [
    {
      id: "file",
      label: "Файл",
      items: [
        {
          id: "open-folder",
          label: "Открыть папку проекта…",
          hint: "Chromium",
          onSelect: () => void openFolder(),
        },
        {
          id: "save-folder",
          label: folderName ? `Записать в «${folderName}»` : "Записать в папку…",
          hint: folderName ? undefined : "Chromium",
          onSelect: () => void saveFolder(),
        },
        {
          id: "export-zip",
          label: "Скачать ZIP",
          hint: ".zip",
          onSelect: () => void exportZip(session.name),
        },
        { id: "reset", label: "Другой проект…", onSelect: onResetSession },
      ],
    },
    {
      id: "commands",
      label: "Команды",
      items: [
        { id: "palette", label: "Палитра команд", hint: "⌘K", onSelect: onOpenPalette },
        {
          id: "new-chat",
          label: "Новый чат",
          onSelect: () => (isAgentMode ? agentChat.reset() : mentorChat.reset()),
        },
        {
          id: "checkpoint",
          label: "Git-чекпоинт",
          onSelect: () => void checkpoint("Чекпоинт из минимального режима"),
        },
        { id: "reset-layout", label: "Сбросить раскладку", onSelect: resetLayout },
        { id: "full-mode", label: "Полный режим воркспейса", onSelect: onSwitchToFull },
      ],
    },
    {
      id: "run",
      label: "Запуск",
      items: [
        {
          id: "build",
          label: isBuilding ? "Сборка идёт…" : "Собрать предпросмотр",
          disabled: isBuilding,
          onSelect: () => {
            openRightTab("browser");
            void buildPreview();
          },
        },
        { id: "browser", label: "Открыть браузер", onSelect: () => openRightTab("browser") },
      ],
    },
  ];

  const handleModeChange = useCallback(
    (next: ChatTab) => {
      if (next === "agent" && tutorOnly) return;
      onChatTabChange(next);
    },
    [onChatTabChange, tutorOnly],
  );

  const handleSubmit = useCallback(() => {
    const text = draft.trim();
    if (!text || activeStreaming) return;

    const message =
      attachments.length > 0
        ? `${text}\n\nФайлы для контекста: ${attachments.map((path) => `@${path}`).join(" ")}`
        : text;

    if (isAgentMode) {
      void agentChat.submit(message);
    } else {
      void mentorChat.send(message, step?.id ?? null);
    }

    setDraft("");
    setAttachments([]);
  }, [activeStreaming, agentChat, attachments, draft, isAgentMode, mentorChat, step]);

  const handleStop = useCallback(() => {
    if (isAgentMode) agentChat.stop();
    else mentorChat.stop();
  }, [agentChat, isAgentMode, mentorChat]);

  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-background text-foreground">
      <h1 className="sr-only">{session.name}</h1>
      <header
        ref={menuRef}
        className="flex h-12 shrink-0 items-center gap-1 border-b border-border/60 bg-background px-2 sm:px-3"
      >
        <Link href="/home" className="mr-1 flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-md bg-foreground font-mono text-[10px] font-bold tracking-tight text-background">
            CS
          </span>
          <span className="text-sm font-semibold tracking-tight">CodeSage</span>
        </Link>

        <Link
          href="/home"
          aria-label="Home"
          title="Home"
          className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <HomeIcon className="size-4" />
        </Link>

        <button
          type="button"
          onClick={() => setEditorOpen((open) => !open)}
          aria-label="Редактор"
          aria-pressed={editorOpen}
          title="Редактор слева: файлы и ветки"
          className={cn(
            "flex size-8 items-center justify-center rounded-lg transition-colors",
            editorOpen
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <Code2 className="size-4" />
        </button>

        <div className="ml-1 flex items-center gap-0.5">
          {menus.map((menu) => (
            <div key={menu.id} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={openMenu === menu.id}
                onClick={() => setOpenMenu((current) => (current === menu.id ? null : menu.id))}
                className={cn(
                  "rounded-md px-2 py-1 text-xs transition-colors",
                  openMenu === menu.id
                    ? "bg-foreground/10 text-foreground"
                    : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
                )}
              >
                {menu.label}
              </button>

              {openMenu === menu.id ? (
                <div
                  role="menu"
                  aria-label={menu.label}
                  className="absolute left-0 top-full z-50 mt-1 w-64 rounded-xl border border-border/60 bg-background p-1 shadow-lg"
                >
                  {menu.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      disabled={item.disabled}
                      onClick={() => {
                        setOpenMenu(null);
                        item.onSelect();
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
                        item.disabled
                          ? "cursor-not-allowed text-muted-foreground/50"
                          : "text-foreground hover:bg-muted",
                      )}
                    >
                      <span className="truncate">{item.label}</span>
                      {item.hint ? (
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                          {item.hint}
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-2 pl-2">
          {tutorOnly ? (
            <span className="hidden rounded-full border border-border/60 px-2 py-0.5 text-[10px] text-muted-foreground sm:inline">
              только наставник
            </span>
          ) : null}
          {!tutorOnly && onOpenPlan ? (
            <button
              type="button"
              onClick={onOpenPlan}
              title="План работы агента"
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-primary/15"
            >
              <ListChecks className="size-3.5" aria-hidden="true" />
              {planLabel ?? "План"}
            </button>
          ) : null}
          {!tutorOnly ? (
            <button
              type="button"
              aria-pressed={agentSettings.autonomous}
              onClick={() =>
                saveAgentSettings({ autonomous: !agentSettings.autonomous })
              }
              title="Автономный режим: агент проходит все шаги плана за один запуск"
              className={cn(
                "hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors sm:inline-flex",
                agentSettings.autonomous
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-primary/40 bg-primary/10 text-foreground hover:bg-primary/15",
              )}
            >
              <Zap className="size-3.5" aria-hidden="true" />
              Автономно
            </button>
          ) : null}
          <button
            type="button"
            aria-pressed={activePanelOpen}
            onClick={() => {
              setHandledPreview(previewRequest);
              setPanelOpen((visible) => !visible);
            }}
            className={cn(
              "rounded-lg border border-border/60 px-2.5 py-1 text-xs transition-colors",
              activePanelOpen
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Панели
          </button>
        </div>
      </header>

      {banner ? <div className="shrink-0 border-b border-border/60 px-4 py-2">{banner}</div> : null}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {editorOpen ? (
          <MinimalEditorDock
            ide={ide}
            activePath={activePath}
            isBooting={isBooting}
            readOnly={editorReadOnly}
            onSelectFile={onSelectFile}
            onReveal={onReveal}
            reveal={reveal}
            onOpenProjectSearch={onOpenProjectSearch}
            onCreateFile={onCreateFile}
            onRenameFile={onRenameFile}
            onDeleteFile={onDeleteFile}
            onOpenPalette={onOpenPalette}
            onClose={() => setEditorOpen(false)}
          />
        ) : null}

        <main
          className={cn(
            "relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden",
            editorOpen && "hidden lg:flex",
          )}
        >
          <div className="flex min-h-0 flex-1 flex-col items-center overflow-hidden px-4 pb-4 pt-6 sm:pt-10">
            <header className="w-full max-w-3xl shrink-0 text-center">
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                CodeSage <span className="text-muted-foreground">·</span> чем займёмся?
              </h2>
              <p className="mt-2 flex flex-wrap items-center justify-center gap-2 font-mono text-[11px] text-muted-foreground">
                <span className="max-w-full truncate">{projectPath}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <GitBranch className="size-3.5" aria-hidden="true" />
                  main
                </span>
              </p>
            </header>

            {hasMessages ? (
              <div className="mt-4 flex min-h-0 w-full max-w-4xl flex-1 flex-col overflow-hidden rounded-2xl border border-border/60 bg-background">
                <ChatMessages
                  items={items}
                  className="px-4 py-4"
                  onSuggestion={
                    isAgentMode
                      ? (prompt) => {
                          if (!activeStreaming) void agentChat.submit(prompt);
                        }
                      : undefined
                  }
                />

                {isAgentMode && agentChat.patches.length > 0 ? (
                  autonomousActive || agentChat.pendingCount === 0 ? (
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/60 px-3 py-2 text-[11px]">
                      <span className="text-muted-foreground">
                        Применено {filesLabel(appliedFiles)}
                      </span>
                      <button
                        type="button"
                        onClick={() => openRightTab("changes")}
                        className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
                      >
                        открыть в «Изменениях»
                      </button>
                    </div>
                  ) : (
                    <div className="scroll-slim max-h-56 shrink-0 space-y-2 overflow-y-auto border-t border-border/60 px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-medium">
                          Правки агента · {filesLabel(agentChat.summary.files.length)}
                        </p>
                        <button
                          type="button"
                          onClick={() => void agentChat.applyAll()}
                          disabled={agentChat.pendingCount === 0}
                          className="text-[11px] text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-40"
                        >
                          Применить все{agentChat.pendingCount > 0 ? ` (${agentChat.pendingCount})` : ""}
                        </button>
                      </div>
                      {agentChat.patches.map((entry) => (
                        <DiffCard
                          key={entry.view.id}
                          view={entry.view}
                          status={entry.status}
                          error={entry.error}
                          disabled={agentChat.isRunning}
                          onApply={(view) => void agentChat.apply(view)}
                          onReject={agentChat.reject}
                        />
                      ))}
                    </div>
                  )
                ) : null}
              </div>
            ) : (
              <div className="mt-6 flex min-h-0 w-full max-w-4xl flex-1 flex-col items-center justify-center">
                <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                  Быстрый старт
                </p>
                <div className="mt-3 grid w-full gap-2 sm:grid-cols-3">
                  {QUICK_ACTIONS[isAgentMode ? "agent" : "mentor"].map((action) => (
                    <button
                      key={action.title}
                      type="button"
                      onClick={() => setDraft(action.prompt)}
                      title={action.prompt}
                      className="rounded-xl border border-border/60 bg-background p-3 text-left transition-colors hover:border-primary/40 hover:bg-muted/50"
                    >
                      <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                        <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                        {action.title}
                      </span>
                      <span className="mt-1 block text-[11px] leading-5 text-muted-foreground">
                        {action.hint}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4 w-full max-w-3xl shrink-0">
              {activeError ? (
                <p className="mb-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs leading-5 text-destructive">
                  {activeError}
                </p>
              ) : null}

              {isAgentMode && !autonomousActive ? (
                <ToolApprovalList
                  approvals={agentChat.approvals}
                  onResolve={agentChat.resolveApproval}
                  className="mb-2 space-y-2"
                />
              ) : null}

              {tutorOnly ? (
                <p className="mb-2 rounded-xl border border-border/60 bg-muted/40 px-3 py-2 text-[11px] leading-5 text-muted-foreground">
                  Режим задания: доступен только наставник. Патчи и SEARCH/REPLACE не
                  применяются автоматически — готовый код наставник покажет текстом, его можно
                  скопировать.
                </p>
              ) : null}

              {chatTab === "mentor" && attempt?.hintLevel ? (
                <p className="mb-2 text-center text-[11px] text-muted-foreground">
                  попытка {attempt.attempts} · подсказка {attempt.hintLevel} из 5
                  {attempt.hint ? `: ${attempt.hint.toLowerCase()}` : ""}
                </p>
              ) : null}

              <MinimalComposer
                value={draft}
                onChange={setDraft}
                onSubmit={handleSubmit}
                streaming={activeStreaming}
                onStop={handleStop}
                mode={chatTab}
                onModeChange={handleModeChange}
                tutorOnly={tutorOnly}
                files={files}
                attachments={attachments}
                onAttachmentsChange={setAttachments}
              />
            </div>
          </div>
        </main>

        {activePanelOpen ? (
          <aside
            className={cn(
              "flex min-h-0 max-h-[45vh] w-full shrink-0 flex-col border-t border-border/60 bg-background lg:max-h-none lg:w-[340px] lg:border-l lg:border-t-0 xl:w-[380px]",
              editorOpen && "hidden lg:flex",
            )}
          >
            <div
              role="tablist"
              aria-label="Правая панель"
              className="flex shrink-0 items-center gap-1 border-b border-border/60 px-2"
            >
              {RIGHT_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeRightTab === tab.id}
                  onClick={() => openRightTab(tab.id)}
                  className={cn(
                    "border-b-2 px-2.5 py-2.5 text-xs transition-colors",
                    activeRightTab === tab.id
                      ? "border-foreground font-medium text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="scroll-slim min-h-0 flex-1 overflow-y-auto p-3">
              {activeRightTab === "terminal" ? (
                <TerminalPane logs={logs} onRun={run} defaultOpen={logs.length > 0} />
              ) : null}

              {activeRightTab === "browser" ? (
                <PreviewPane
                  preview={preview}
                  isBuilding={isBuilding}
                  onBuild={() => void buildPreview()}
                  agent={browserAgent}
                  scenarioEnabled={!tutorOnly}
                />
              ) : null}

              {activeRightTab === "changes" ? (
                <div className="flex flex-col gap-3">
                  <RecentChanges changes={changes} onRefresh={refreshGit} />
                  {/* Публикация доступна и в минималистичном режиме: агент умеет пушить сам,
                      но кнопка Push/Pages/сборки нужна и руками. */}
                  <GithubPanel
                    files={files}
                    readFile={readFile}
                    writeFile={writeFile}
                    deleteFile={deleteFile}
                    autoCheckpoint={autoCheckpoint}
                    refreshGit={refreshGit}
                    sessionId={session.sessionId}
                  />
                </div>
              ) : null}
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}




