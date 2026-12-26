"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ListChecks } from "lucide-react";

import { CONTOURS, getProfile, type ContourId } from "@/lib/core/profiles";
import { cn } from "@/lib/utils";

export interface MenuItem {
  id: string;
  label: string;
  /** Горячая клавиша или короткое пояснение справа. */
  hint?: string;
  disabled?: boolean;
  /** Галочка слева: выбранный контур, включённая панель. */
  checked?: boolean;
  onSelect: () => void;
}

interface MenuGroup {
  id: string;
  label: string;
  items: MenuItem[];
}

interface WorkspaceMenuBarProps {
  contour: ContourId;
  onContourChange: (next: ContourId) => void;
  /** Скрытая левая панель: она же «проводник» из меню, а не постоянная колонка. */
  leftVisible: boolean;
  onToggleLeft: () => void;
  /** Канвас плана агента: кнопка видна всегда, состояние — локальное. */
  onTogglePlan: () => void;
  planLabel: string;
  sessionName: string;
  sessionMeta: string;
  /** Подробности сессии (id, префикс, объём) — только в подсказке, не в шапке. */
  sessionTitle?: string;
  status: string;
  statusError: boolean;
  isBuilding: boolean;
  onBuild: () => void;
  onShowPreview: () => void;
  onOpenFolder: () => void;
  onSaveFolder: () => void;
  onExportZip: () => void;
  canSaveFolder: boolean;
  folderName: string | null;
  onCheckpoint: () => void;
  onOpenPalette: () => void;
  onResetLayout: () => void;
  onReset: () => void;
}

/**
 * Верхнее меню воркспейса в духе VS Code: `CodeSage | Файл | Команды | Контур | Запуск`.
 *
 * Меню — данные: пункты собираются из пропсов, поэтому новое действие не
 * требует правки разметки. Контур вынесен отдельным меню с галочкой: выбор
 * контура — это выбор разрешений, его должно быть видно. Список инструментов
 * всё равно фильтрует сервер.
 */
export function WorkspaceMenuBar({
  contour,
  onContourChange,
  leftVisible,
  onToggleLeft,
  onTogglePlan,
  planLabel,
  sessionName,
  sessionMeta,
  sessionTitle,
  status,
  statusError,
  isBuilding,
  onBuild,
  onShowPreview,
  onOpenFolder,
  onSaveFolder,
  onExportZip,
  canSaveFolder,
  folderName,
  onCheckpoint,
  onOpenPalette,
  onResetLayout,
  onReset,
}: WorkspaceMenuBarProps) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Закрытие по клику вне меню и по Escape: открытое меню не должно «залипать».
  useEffect(() => {
    if (!openMenu) return;

    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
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

  const groups: MenuGroup[] = [
    {
      id: "file",
      label: "Файл",
      items: [
        {
          id: "open-folder",
          label: "Открыть папку проекта…",
          hint: "Chromium",
          onSelect: onOpenFolder,
        },
        {
          id: "save-folder",
          label: folderName ? `Записать в «${folderName}»` : "Записать в папку…",
          disabled: !canSaveFolder,
          hint: folderName ? undefined : "Chromium",
          onSelect: onSaveFolder,
        },
        {
          id: "export-zip",
          label: "Скачать ZIP",
          hint: ".zip",
          disabled: !canSaveFolder,
          onSelect: onExportZip,
        },
        { id: "toggle-left", label: "Файлы и план", checked: leftVisible, onSelect: onToggleLeft },
        { id: "reset", label: "Другой проект…", onSelect: onReset },
      ],
    },
    {
      id: "commands",
      label: "Команды",
      items: [
        { id: "palette", label: "Палитра команд", hint: "⌘K", onSelect: onOpenPalette },
        { id: "checkpoint", label: "Git-чекпоинт", onSelect: onCheckpoint },
        { id: "reset-layout", label: "Сбросить раскладку", onSelect: onResetLayout },
      ],
    },
    {
      id: "contour",
      label: "Контур",
      items: CONTOURS.map((profile) => ({
        id: `contour-${profile.id}`,
        label: profile.label,
        hint: `${profile.tools.length} инструментов`,
        checked: profile.id === contour,
        onSelect: () => onContourChange(profile.id),
      })),
    },
    {
      id: "run",
      label: "Запуск",
      items: [
        {
          id: "build",
          label: isBuilding ? "Сборка идёт…" : "Собрать предпросмотр",
          disabled: isBuilding,
          onSelect: onBuild,
        },
        { id: "preview", label: "Открыть предпросмотр", onSelect: onShowPreview },
      ],
    },
  ];

  // Подпись меню «Контур» показывает выбранный контур: разрешения не прячем.
  const menuLabel = useCallback(
    (group: MenuGroup) => (group.id === "contour" ? getProfile(contour).label : group.label),
    [contour],
  );

  const runItem = (item: MenuItem) => {
    setOpenMenu(null);
    item.onSelect();
  };

  return (
    <div
      ref={rootRef}
      className="flex flex-wrap items-center gap-1 rounded-xl border border-border/60 bg-muted/30 px-1.5 py-1"
    >
      <span className="px-2 text-sm font-semibold tracking-tight">CodeSage</span>

      {groups.map((group) => (
        <div key={group.id} className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={openMenu === group.id}
            onClick={() => setOpenMenu((current) => (current === group.id ? null : group.id))}
            className={cn(
              "rounded-md px-2 py-1 text-xs transition-colors",
              openMenu === group.id
                ? "bg-foreground/10 text-foreground"
                : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
            )}
          >
            {menuLabel(group)}
            <span aria-hidden className="ml-1 opacity-50">
              ▾
            </span>
          </button>

          {openMenu === group.id ? (
            <div
              role="menu"
              aria-label={group.label}
              className="absolute left-0 top-full z-40 mt-1 w-64 rounded-xl border border-border/60 bg-background p-1 shadow-lg"
            >
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => runItem(item)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
                    item.disabled
                      ? "cursor-not-allowed text-muted-foreground/50"
                      : "text-foreground hover:bg-muted",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span aria-hidden className="w-3 shrink-0 text-[10px] text-muted-foreground">
                      {item.checked ? "✓" : ""}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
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

      <span className="ml-auto flex min-w-0 items-center gap-2 pl-2">
        <span
          className="hidden max-w-[14rem] truncate text-[11px] text-muted-foreground sm:block"
          title={sessionTitle ?? `${sessionName} · ${sessionMeta}`}
        >
          {sessionName} · {sessionMeta}
        </span>
        <span
          role="status"
          aria-live="polite"
          className={cn(
            "truncate text-[11px] text-muted-foreground",
            statusError ? "text-destructive" : undefined,
          )}
        >
          {status}
        </span>
        <button
          type="button"
          onClick={onTogglePlan}
          title="План работы агента"
          className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-primary/15"
        >
          <ListChecks className="size-3.5" aria-hidden="true" />
          {planLabel}
        </button>
        <button
          type="button"
          aria-pressed={leftVisible}
          onClick={onToggleLeft}
          title="Показать или скрыть файлы и план"
          className={cn(
            "rounded-md border border-border/60 px-2 py-1 text-[11px] transition-colors",
            leftVisible
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Файлы
        </button>
      </span>
    </div>
  );
}
