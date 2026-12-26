"use client";

import { Search } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { TaskCard } from "@/components/app/TaskCard";
import {
  categoryLabels,
  severityLabels,
  taskStepKey,
  type TaskCategory,
  type TaskSeverity,
  type TaskSummary,
} from "@/content/tasks";
import {
  getLearningSnapshot,
  getServerLearningSnapshot,
  hydrateLearningProgress,
  subscribeLearning,
} from "@/lib/client/progress";
import { cn } from "@/lib/utils";

const categories = Object.keys(categoryLabels) as TaskCategory[];
const severities: TaskSeverity[] = ["critical", "major", "minor"];

function chipClass(active: boolean): string {
  return cn(
    "rounded-full border px-3 py-1 text-xs transition-colors",
    active
      ? "border-foreground/40 bg-foreground text-background"
      : "border-border/60 text-muted-foreground hover:text-foreground",
  );
}

/**
 * Каталог задач с поиском и фильтрами. Сервер отдаёт сводки без функций
 * проверок, поэтому список остаётся статическим, а фильтрация и отметки
 * «решено» живут в браузере.
 */
export function TaskCatalog({ tasks }: { tasks: TaskSummary[] }) {
  const progress = useSyncExternalStore(
    subscribeLearning,
    getLearningSnapshot,
    getServerLearningSnapshot,
  );
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<TaskCategory | "all">("all");
  const [severity, setSeverity] = useState<TaskSeverity | "all">("all");

  useEffect(() => {
    hydrateLearningProgress();
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();

    return tasks.filter((task) => {
      if (category !== "all" && task.category !== category) return false;
      if (severity !== "all" && task.severity !== severity) return false;
      if (!needle) return true;

      const haystack = `${task.title} ${task.summary} ${categoryLabels[task.category]}`.toLowerCase();
      return haystack.includes(needle);
    });
  }, [tasks, query, category, severity]);

  const solved = tasks.filter((task) =>
    progress.completedKeys.includes(taskStepKey(task.id)),
  ).length;
  const filtersActive = query.trim().length > 0 || category !== "all" || severity !== "all";

  const resetFilters = () => {
    setQuery("");
    setCategory("all");
    setSeverity("all");
  };

  return (
    <div>
      <div className="flex flex-col gap-3">
        <label className="relative block">
          <span className="sr-only">Поиск по задачам</span>
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Поиск: N+1, гонка, утечка…"
            className="w-full rounded-xl border border-border/60 bg-background py-2 pr-3 pl-9 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </label>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 font-mono text-[11px] text-muted-foreground">тема</span>
          <button
            type="button"
            onClick={() => setCategory("all")}
            aria-pressed={category === "all"}
            className={chipClass(category === "all")}
          >
            все
          </button>
          {categories.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setCategory(item)}
              aria-pressed={category === item}
              className={chipClass(category === item)}
            >
              {categoryLabels[item]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 font-mono text-[11px] text-muted-foreground">важность</span>
          <button
            type="button"
            onClick={() => setSeverity("all")}
            aria-pressed={severity === "all"}
            className={chipClass(severity === "all")}
          >
            все
          </button>
          {severities.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setSeverity(item)}
              aria-pressed={severity === item}
              className={chipClass(severity === item)}
            >
              {severityLabels[item]}
            </button>
          ))}
          <p className="ml-auto font-mono text-[11px] text-muted-foreground">
            показано {filtered.length} из {tasks.length}
            {solved > 0 ? ` · решено ${solved}` : ""}
          </p>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-border/60 p-8 text-center">
          <p className="text-sm font-medium">Ничего не нашлось</p>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            Попробуйте другой запрос или сбросьте фильтры.
          </p>
          {filtersActive ? (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 text-xs underline underline-offset-4"
            >
              Сбросить фильтры
            </button>
          ) : null}
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {filtered.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              solved={progress.completedKeys.includes(taskStepKey(task.id))}
            />
          ))}
        </div>
      )}
    </div>
  );
}
