"use client";

import { useCallback, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";

import { SplitHandle } from "@/components/workspace/SplitHandle";
import {
  PANE_LIMITS,
  getLayoutSnapshot,
  getServerLayoutSnapshot,
  setPaneWidth,
  subscribeLayout,
} from "@/lib/client/workspace-layout";
import { cn } from "@/lib/utils";

export type WorkspacePane = "files" | "code" | "chat";

const MOBILE_TABS: ReadonlyArray<{ id: WorkspacePane; label: string }> = [
  { id: "files", label: "Файлы и план" },
  { id: "code", label: "Код" },
  { id: "chat", label: "Чат" },
];

interface WorkspaceLayoutProps {
  files: ReactNode;
  code: ReactNode;
  chat: ReactNode;
  /** Активная панель на телефоне: на десктопе видны все три. */
  mobilePane: WorkspacePane;
  onMobilePaneChange: (pane: WorkspacePane) => void;
  /**
   * Левая колонка (файлы и план) скрывается по умолчанию: в духе VS Code её
   * открывает меню, а не постоянная полоса. Место отдаётся редактору.
   */
  showLeft: boolean;
}

/**
 * Три панели воркспейса: файлы, редактор и чат. Ширины боковых панелей — из
 * внешнего стора (localStorage), поэтому раскладка помнится между заходами.
 * Ресайз — только на десктопе; на телефоне панели переключаются табами.
 */
export function WorkspaceLayout({
  files,
  code,
  chat,
  mobilePane,
  onMobilePaneChange,
  showLeft,
}: WorkspaceLayoutProps) {
  const layout = useSyncExternalStore(
    subscribeLayout,
    getLayoutSnapshot,
    getServerLayoutSnapshot,
  );

  const handleLeft = useCallback((width: number) => setPaneWidth("left", width), []);
  const handleRight = useCallback((width: number) => setPaneWidth("right", width), []);

  const paneClass = (pane: WorkspacePane) =>
    cn(
      "min-h-0 min-w-0 flex-col gap-3 pb-1",
      // Чат скроллится внутри сообщений, а не всей колонкой: иначе поле ввода
      // и кнопки уезжают за экран, а карточки правок обрезаются.
      pane === "chat" ? "overflow-hidden" : "overflow-y-auto",
      mobilePane === pane ? "flex" : "hidden",
      "lg:flex",
    );

  // Скрытый проводник не должен остаться активной панелью на телефоне.
  const mobileTabs = showLeft ? MOBILE_TABS : MOBILE_TABS.filter((tab) => tab.id !== "files");

  // Число колонок зависит от того, показан ли проводник: считаем шаблон строкой.
  const columns = showLeft
    ? "var(--ws-left) 0.75rem minmax(0,1fr) 0.75rem var(--ws-right)"
    : "minmax(0,1fr) 0.75rem var(--ws-right)";

  return (
    <div className="mt-2 flex min-h-0 flex-1 flex-col gap-2">
      <div
        role="tablist"
        aria-label="Панель воркспейса"
        className="flex items-center gap-1 rounded-xl border border-border/60 p-1 lg:hidden"
      >
        {mobileTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={mobilePane === tab.id}
            onClick={() => onMobilePaneChange(tab.id)}
            className={cn(
              "flex-1 rounded-lg px-2 py-1.5 text-xs transition-colors",
              mobilePane === tab.id
                ? "bg-foreground font-medium text-background"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div
        style={
          {
            "--ws-left": `${layout.left}px`,
            "--ws-right": `${layout.right}px`,
            "--ws-columns": columns,
          } as CSSProperties
        }
        className="grid min-h-0 flex-1 gap-3 lg:[grid-template-columns:var(--ws-columns)]"
      >
        {showLeft ? (
          <>
            <div className={paneClass("files")}>{files}</div>

            <div className="hidden lg:flex">
              <SplitHandle
                label="Ширина панели файлов"
                side="left"
                value={layout.left}
                min={PANE_LIMITS.left.min}
                max={PANE_LIMITS.left.max}
                onChange={handleLeft}
              />
            </div>
          </>
        ) : null}

        <div className={paneClass("code")}>{code}</div>

        <div className="hidden lg:flex">
          <SplitHandle
            label="Ширина панели чата"
            side="right"
            value={layout.right}
            min={PANE_LIMITS.right.min}
            max={PANE_LIMITS.right.max}
            onChange={handleRight}
          />
        </div>

        <div className={paneClass("chat")}>{chat}</div>
      </div>
    </div>
  );
}
