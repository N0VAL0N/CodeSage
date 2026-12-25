"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useSyncExternalStore } from "react";
import { CircleDot, FolderOpen, Play, Trash2 } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  getProjectsSnapshot,
  getServerProjectsSnapshot,
  loadProjectSnapshot,
  removeProject,
  subscribeProjects,
  touchProject,
  type ProjectRecord,
} from "@/lib/client/projects";
import {
  clearProjectSession,
  getProjectSessionSnapshot,
  getServerProjectSessionSnapshot,
  saveProjectSession,
  subscribeProjectSession,
} from "@/lib/client/session-storage";
import { filesLabel } from "@/lib/client/plural";
import { cn } from "@/lib/utils";

interface ProjectsPanelProps {
  /** Сколько проектов показать: на главной хватает трёх-четырёх. */
  limit?: number;
  /** Полный список на /projects сам рисует заголовок страницы. */
  showHeader?: boolean;
  /** На главной — крупные карточки в две колонки, в списке — компактные строки. */
  layout?: "list" | "grid";
}

function formatDate(timestamp: number): string {
  if (!timestamp) return "—";
  return new Date(timestamp).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
}

function formatSize(bytes: number): string {
  if (bytes <= 0) return "0 КБ";
  const kb = bytes / 1024;
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} МБ` : `${kb.toFixed(0)} КБ`;
}

/**
 * Список проектов на устройстве: открыть, удалить, создать новый.
 *
 * Данные лежат в localStorage, поэтому сервер отдаёт пустой снимок, а клиент
 * дорисовывает список после гидратации — разметка при этом совпадает.
 */
export function ProjectsPanel({ limit, showHeader = true, layout = "list" }: ProjectsPanelProps) {
  const router = useRouter();
  const projects = useSyncExternalStore(
    subscribeProjects,
    getProjectsSnapshot,
    getServerProjectsSnapshot,
  );
  const active = useSyncExternalStore(
    subscribeProjectSession,
    getProjectSessionSnapshot,
    getServerProjectSessionSnapshot,
  );

  const [error, setError] = useState<string | null>(null);

  const visible = limit ? projects.slice(0, limit) : projects;

  const handleOpen = useCallback(
    (record: ProjectRecord) => {
      setError(null);

      // Активный проект уже в памяти вкладки: исходники и раскладка на месте.
      if (active?.sessionId === record.sessionId) {
        touchProject(record.sessionId);
        router.push("/project");
        return;
      }

      const session = loadProjectSnapshot(record.sessionId);
      if (!session) {
        setError(
          `Скелет проекта «${record.name}» не сохранился на устройстве. Загрузите папку заново — ` +
            "исходники не покидают браузер и в список не входят.",
        );
        return;
      }

      saveProjectSession(session);
      touchProject(record.sessionId);
      router.push("/project");
    },
    [active, router],
  );

  const handleRemove = useCallback(
    (record: ProjectRecord) => {
      removeProject(record.sessionId);

      // Удаляем именно открытый проект: сессию тоже нужно очистить, иначе
      // `/project` снова покажет удалённый список файлов.
      if (active?.sessionId === record.sessionId) {
        clearProjectSession();
      }
    },
    [active],
  );


  return (
    <div className="flex flex-col gap-3">
      {showHeader ? (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-medium">Проекты</h2>
          <p className="font-mono text-[11px] text-muted-foreground">
            {projects.length} на устройстве
          </p>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm leading-6 text-destructive">
          {error}
        </p>
      ) : null}

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border/60 p-5">
          <p className="text-sm font-medium">Пока ни одного проекта</p>
          <p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">
            Импортируйте папку с кодом: скелет собирается в браузере, секреты маскируются, а
            проект появится в этом списке.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href="/project/new?create=1"
              className={cn(buttonVariants({ size: "sm", variant: "outline" }), "inline-flex")}
            >
              Создать с нуля
            </Link>
            <Link
              href="/project/new"
              className={cn(buttonVariants({ size: "sm" }), "inline-flex")}
            >
              Загрузить проект
            </Link>
          </div>
        </div>
      ) : (
        <ul className={layout === "grid" ? "grid gap-3 sm:grid-cols-2" : "flex flex-col gap-2"}>
          {visible.map((record) => {
            const isActive = active?.sessionId === record.sessionId;

            return (
              <li
                key={record.sessionId}
                className={cn(
                  "rounded-2xl border p-4 transition-colors",
                  layout === "grid"
                    ? "flex flex-col justify-between gap-4"
                    : "flex flex-wrap items-center justify-between gap-3",
                  isActive
                    ? "border-primary/40 bg-primary/5 shadow-sm"
                    : "border-border/60 hover:border-border",
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-xl border",
                        isActive
                          ? "border-primary/30 bg-primary/10 text-primary"
                          : "border-border/60 bg-muted text-muted-foreground",
                      )}
                    >
                      <FolderOpen className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-base leading-tight font-semibold">
                        <span className="truncate">{record.name}</span>
                        {isActive ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-[10px] font-medium tracking-wide text-success uppercase">
                            <CircleDot className="size-3" aria-hidden="true" />
                            Открыт
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-1.5 font-mono text-[11px] text-muted-foreground">
                        {filesLabel(record.files)} · ~{record.estimatedTokens} токенов ·{" "}
                        {formatSize(record.totalBytes)} · {formatDate(record.openedAt)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className={cn("flex items-center gap-2", layout === "grid" && "mt-auto")}>
                  <Button
                    size={layout === "grid" ? "default" : "sm"}
                    variant={isActive ? "default" : "outline"}
                    className={layout === "grid" ? "flex-1" : undefined}
                    onClick={() => handleOpen(record)}
                  >
                    {isActive ? (
                      <>
                        <Play className="size-3.5" aria-hidden="true" />
                        Продолжить
                      </>
                    ) : (
                      "Открыть"
                    )}
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleRemove(record)}
                    aria-label={`Удалить проект ${record.name}`}
                    title="Удалить проект"
                    className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {limit && projects.length > visible.length ? (
        <Link
          href="/projects"
          className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          Все проекты ({projects.length})
        </Link>
      ) : null}
    </div>
  );
}
