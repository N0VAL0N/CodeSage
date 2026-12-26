"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";

import { taskStepKey, taskXp } from "@codesage/content/tasks";
import { listGeneratedTasks, type GeneratedTaskRecord } from "@/lib/client/generated-tasks";
import { taskDifficulty, taskLanguage } from "@/lib/classes/task-generation";
import {
  getLearningSnapshot,
  getServerLearningSnapshot,
  hydrateLearningProgress,
  subscribeLearning,
} from "@/lib/client/progress";
import { cn } from "@/lib/utils";

/**
 * Сохранённые сгенерированные задачи. Список лежит в localStorage, поэтому до
 * гидратации рисуем пустую заглушку — иначе серверный HTML разойдётся с клиентом.
 */
export function GeneratedTaskList() {
  const [tasks, setTasks] = useState<GeneratedTaskRecord[] | null>(null);
  const progress = useSyncExternalStore(
    subscribeLearning,
    getLearningSnapshot,
    getServerLearningSnapshot,
  );

  useEffect(() => {
    let cancelled = false;

    void Promise.resolve().then(() => {
      if (cancelled) return;
      setTasks(listGeneratedTasks());
      hydrateLearningProgress();
    });

    return () => {
      cancelled = true;
    };
  }, []);

  if (tasks === null) {
    return <p className="text-sm text-muted-foreground">Загружаем задачи…</p>;
  }

  if (tasks.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border/60 p-6">
        <p className="text-sm font-medium">Сгенерированных задач пока нет</p>
        <p className="mt-2 max-w-xl text-xs leading-5 text-muted-foreground">
          Нажми «Сгенерировать задачу»: выбери сложность и стек, получи задачу с файлами и
          проверками. Она сохранится на этом устройстве и появится здесь.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {tasks.map((task) => {
        const solved = progress.completedKeys.includes(taskStepKey(task.id));
        const severity = task.difficulty === "senior" ? "critical" : "major";

        return (
          <Link
            key={task.id}
            href={`/tasks/generated/${task.id}/solve`}
            aria-label={`${task.title}${solved ? " — решено" : ""}`}
            className={cn(
              "group flex flex-col rounded-2xl border p-5 transition-colors",
              solved
                ? "border-border/40 bg-muted/20 hover:border-foreground/20"
                : "border-border/60 hover:border-foreground/25 hover:bg-muted/20",
            )}
          >
            <div className="flex items-center gap-2 text-xs">
              <span className="rounded-full border border-border/60 px-2 py-0.5">
                {taskDifficulty(task.difficulty).label}
              </span>
              <span className="text-muted-foreground">{taskLanguage(task.language).label}</span>
              <span className="ml-auto font-mono text-[11px] text-muted-foreground">
                {taskXp(severity)} XP
              </span>
            </div>

            <h3 className="mt-4 font-medium text-balance group-hover:underline">{task.title}</h3>
            <p className="mt-2 line-clamp-3 flex-1 text-sm leading-6 text-muted-foreground">
              {task.description || "Сгенерированная задача: найди дефект и почини поведение."}
            </p>

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/60 pt-3 text-xs">
              <span className="font-mono text-[11px] text-muted-foreground">
                {task.files.length} файл(а) · {task.testCases.length} проверки
              </span>
              {solved ? (
                <span className="text-[11px] text-success">решено</span>
              ) : (
                <span className="text-[11px] text-muted-foreground transition-colors group-hover:text-foreground">
                  Открыть →
                </span>
              )}
            </div>
          </Link>
        );
      })}
    </div>
  );
}
