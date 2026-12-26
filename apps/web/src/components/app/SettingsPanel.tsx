"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import {
  getAgentSettingsSnapshot,
  getServerAgentSettingsSnapshot,
  saveAgentSettings,
  subscribeAgentSettings,
  type AgentSettings,
} from "@/lib/client/agent-settings";
import {
  getContourSnapshot,
  getServerContourSnapshot,
  saveContour,
  subscribeContour,
} from "@/lib/client/agent-session";
import {
  clearProjects,
  getProjectsSnapshot,
  getServerProjectsSnapshot,
  subscribeProjects,
} from "@/lib/client/projects";
import { resetLearningProgress } from "@/lib/client/progress";
import {
  getEditorSettingsSnapshot,
  getServerEditorSettingsSnapshot,
  saveEditorSettings,
  subscribeEditorSettings,
  type EditorSettings,
  type EditorThemeMode,
} from "@/lib/client/editor-settings";
import { clearProjectSession } from "@/lib/client/session-storage";
import { getServerThemeSnapshot, getThemeSnapshot, setTheme, subscribeTheme } from "@/lib/client/theme";
import { resetLayout } from "@/lib/client/workspace-layout";
import {
  getServerWorkspaceModeSnapshot,
  getWorkspaceModeSnapshot,
  saveWorkspaceMode,
  subscribeWorkspaceMode,
  type WorkspaceMode,
} from "@/lib/client/workspace-mode";
import { CONTOURS, getProfile } from "@/lib/core/profiles";
import { cn } from "@/lib/utils";

const CARD = "rounded-2xl border border-border/60 p-5";

/** Кнопка «точно?»: первое нажатие просит подтвердить, второе — выполняет. */
function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  description,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  description: string;
}) {
  const [armed, setArmed] = useState(false);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="max-w-md text-xs leading-5 text-muted-foreground">{description}</p>
      <Button
        size="sm"
        variant={armed ? "destructive" : "outline"}
        onClick={() => {
          if (!armed) {
            setArmed(true);
            return;
          }
          onConfirm();
          setArmed(false);
        }}
        onBlur={() => setArmed(false)}
      >
        {armed ? confirmLabel : label}
      </Button>
    </div>
  );
}

/**
 * Настройки устройства: тема, контур агента и локальные данные.
 *
 * Контур — это выбор разрешений (какие инструменты у агента), поэтому он
 * вынесен списком с описанием: сервер всё равно фильтрует инструменты по
 * профилю, клиент лишь просит контур.
 */
export function SettingsPanel() {
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);
  const workspaceMode = useSyncExternalStore(
    subscribeWorkspaceMode,
    getWorkspaceModeSnapshot,
    getServerWorkspaceModeSnapshot,
  );
  const contour = useSyncExternalStore(subscribeContour, getContourSnapshot, getServerContourSnapshot);
  const agentSettings = useSyncExternalStore(
    subscribeAgentSettings,
    getAgentSettingsSnapshot,
    getServerAgentSettingsSnapshot,
  );
  const editorSettings = useSyncExternalStore(
    subscribeEditorSettings,
    getEditorSettingsSnapshot,
    getServerEditorSettingsSnapshot,
  );
  const projects = useSyncExternalStore(subscribeProjects, getProjectsSnapshot, getServerProjectsSnapshot);

  const agentToggles: ReadonlyArray<{
    key: keyof AgentSettings;
    label: string;
    description: string;
  }> = [
    {
      key: "autoApproveEdits",
      label: "Правки в файлах — сразу",
      description:
        "SEARCH/REPLACE-патчи применяются по мере ответа, и код меняется в редакторе в реальном времени. Выключи, чтобы агент только предлагал диффы с кнопкой «Применить».",
    },
    {
      key: "autoApproveCommands",
      label: "Команды терминала — без подтверждения",
      description:
        "Разрешает агенту выполнять run_terminal_command самому. Выключено — каждый вызов ждёт «Разрешить / Отклонить».",
    },
    {
      key: "autoApproveTools",
      label: "Остальные инструменты — без подтверждения",
      description:
        "Создание файлов, сборка предпросмотра и git-коммиты без вопроса. Чтение файлов, поиск и git status подтверждения не требуют никогда.",
    },
    {
      key: "autonomous",
      label: "Автономный режим",
      description:
        "Агент проходит все шаги общего плана за один запуск, дробит шаг на под-шаги и просит несколько tool_calls за ответ. Работает только в контуре «Разработка»: в «Наставнике» и режиме задания флаг игнорируется. Подтверждения команд и инструментов по-прежнему решают переключатели выше.",
    },
  ];

  const [notice, setNotice] = useState<string | null>(null);

  const handleResetLayout = useCallback(() => {
    resetLayout();
    setNotice("Раскладка воркспейса сброшена к значениям по умолчанию.");
  }, []);

  const handleResetProgress = useCallback(() => {
    resetLearningProgress();
    setNotice("XP и стрик на этом устройстве сброшены. Закрытые шаги маршрута снова активны.");
  }, []);

  const handleClearProjects = useCallback(() => {
    clearProjects();
    clearProjectSession();
    setNotice("Список проектов и активная сессия очищены. Исходники в песочнице остаются до перезагрузки.");
  }, []);

  return (
    <div className="flex flex-col gap-6">
      {notice ? (
        <p role="status" className="rounded-xl border border-border/60 bg-muted px-3 py-2 text-sm">
          {notice}
        </p>
      ) : null}

      <section className={CARD}>
        <p className="text-sm font-medium">Тема</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Светлая схема — по умолчанию; тёмная хранится на этом устройстве.
        </p>
        <div className="mt-3 flex gap-2">
          {(["light", "dark"] as const).map((value) => (
            <Button
              key={value}
              size="sm"
              variant={theme === value ? "default" : "outline"}
              aria-pressed={theme === value}
              onClick={() => setTheme(value)}
            >
              {value === "light" ? "Светлая" : "Тёмная"}
            </Button>
          ))}
        </div>
      </section>

      <section className={CARD}>
        <p className="text-sm font-medium">Контур агента по умолчанию</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Контур задаёт набор инструментов и объём правок. Список инструментов всё равно
          фильтруется на сервере — клиент не может его расширить.
        </p>
        <ul className="mt-4 flex flex-col gap-2">
          {CONTOURS.map((profile) => {
            const active = profile.id === contour;

            return (
              <li key={profile.id}>
                <button
                  type="button"
                  onClick={() => saveContour(profile.id)}
                  aria-pressed={active}
                  className={cn(
                    "w-full rounded-xl border p-3 text-left transition-colors",
                    active ? "border-foreground/40 bg-muted/40" : "border-border/60 hover:bg-muted/30",
                  )}
                >
                  <span className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-medium">{profile.label}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {profile.tools.length} инструментов · без лимита шагов
                    </span>
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                    {profile.audience}
                  </span>
                  <span className="mt-1 block text-[11px] leading-4 text-muted-foreground/80">
                    {profile.disabledNote}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-[11px] text-muted-foreground">
          Сейчас выбран: {getProfile(contour).label}.
        </p>
      </section>

      <section className={CARD}>
        <p className="text-sm font-medium">Настройки агента</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Что агент делает без подтверждения. Хранятся на этом устройстве в localStorage под ключом
          agent-settings. Безопасные read-only инструменты разрешены всегда.
        </p>
        <ul className="mt-4 flex flex-col gap-3">
          {agentToggles.map((option) => {
            const enabled = agentSettings[option.key];

            return (
              <li key={option.key} className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{option.label}</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{option.description}</p>
                </div>
                <Button
                  size="sm"
                  variant={enabled ? "default" : "outline"}
                  aria-pressed={enabled}
                  onClick={() =>
                    saveAgentSettings({ [option.key]: !enabled } as Partial<AgentSettings>)
                  }
                  className="shrink-0"
                >
                  {enabled ? "Включено" : "Выключено"}
                </Button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className={CARD}>
        <p className="text-sm font-medium">Режим воркспейса: Полный / Минималистичный</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Полный — три панели с файлами, редактором и чатом. Минималистичный — одно поле задачи
          и сворачиваемая панель с терминалом, браузером и изменениями. Выбор хранится в
          localStorage под ключом workspace-mode.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {(
            [
              { value: "full", label: "Полный" },
              { value: "minimal", label: "Минималистичный" },
            ] as const satisfies ReadonlyArray<{ value: WorkspaceMode; label: string }>
          ).map((option) => (
            <Button
              key={option.value}
              size="sm"
              variant={workspaceMode === option.value ? "default" : "outline"}
              aria-pressed={workspaceMode === option.value}
              onClick={() => saveWorkspaceMode(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </section>

      <section className={CARD}>
        <p className="text-sm font-medium">Редактор кода</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Шрифт, отступы, перенос строк, minimap, тема Monaco и автосохранение снимка.
          Хранятся на этом устройстве в localStorage под ключом editor-settings.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Размер шрифта
            <select
              value={editorSettings.fontSize}
              onChange={(event) =>
                saveEditorSettings({ fontSize: Number(event.target.value) } as Partial<EditorSettings>)
              }
              className="rounded-lg border border-border/60 bg-background px-2 py-1.5 text-xs text-foreground"
            >
              {[11, 12, 13, 14, 16, 18, 20].map((size) => (
                <option key={size} value={size}>
                  {size} px
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Отступ таба
            <select
              value={editorSettings.tabSize}
              onChange={(event) =>
                saveEditorSettings({ tabSize: Number(event.target.value) } as Partial<EditorSettings>)
              }
              className="rounded-lg border border-border/60 bg-background px-2 py-1.5 text-xs text-foreground"
            >
              {[2, 4, 8].map((size) => (
                <option key={size} value={size}>
                  {size} пробела
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {(
            [
              { key: "wordWrap", label: "Перенос строк" },
              { key: "minimap", label: "Minimap" },
              { key: "autoSave", label: "Автосохранение снимка" },
            ] as const
          ).map((option) => {
            const enabled = editorSettings[option.key];
            return (
              <Button
                key={option.key}
                size="sm"
                variant={enabled ? "default" : "outline"}
                aria-pressed={enabled}
                onClick={() =>
                  saveEditorSettings({ [option.key]: !enabled } as Partial<EditorSettings>)
                }
              >
                {option.label}: {enabled ? "вкл" : "выкл"}
              </Button>
            );
          })}
        </div>
        <div className="mt-4">
          <p className="text-xs text-muted-foreground">Тема редактора</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {(
              [
                { value: "auto", label: "Как интерфейс" },
                { value: "light", label: "Светлая" },
                { value: "dark", label: "Тёмная" },
              ] as const satisfies ReadonlyArray<{ value: EditorThemeMode; label: string }>
            ).map((option) => (
              <Button
                key={option.value}
                size="sm"
                variant={editorSettings.theme === option.value ? "default" : "outline"}
                aria-pressed={editorSettings.theme === option.value}
                onClick={() => saveEditorSettings({ theme: option.value })}
              >
                {option.label}
              </Button>
            ))}
          </div>
        </div>
      </section>

      <section className={CARD}>
        <p className="text-sm font-medium">Раскладка полного режима</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Ширина панелей и скрытые колонки хранятся в браузере. Сброс вернёт стартовую раскладку.
        </p>
        <div className="mt-3">
          <Button size="sm" variant="outline" onClick={handleResetLayout}>
            Сбросить раскладку
          </Button>
        </div>
      </section>

      <section className={cn(CARD, "flex flex-col gap-4")}>
        <div>
          <p className="text-sm font-medium">Данные на устройстве</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Проектов в списке: {projects.length}. Прогресс, скелеты проектов и тема живут в
            localStorage; аккаунт, классы и лицензии — в БД.
          </p>
        </div>

        <ConfirmButton
          label="Сбросить прогресс"
          confirmLabel="Точно сбросить?"
          onConfirm={handleResetProgress}
          description="Удалит XP, стрик и отмеченные шаги на этом устройстве. Синхронизированный прогресс в БД не трогается."
        />

        <ConfirmButton
          label="Очистить проекты"
          confirmLabel="Точно очистить?"
          onConfirm={handleClearProjects}
          description="Удалит список проектов и их сохранённые скелеты из браузера. Загрузить папку можно заново в любой момент."
        />
      </section>
    </div>
  );
}
