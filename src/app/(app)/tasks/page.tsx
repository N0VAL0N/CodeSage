import type { Metadata } from "next";
import { TaskCatalog } from "@/components/app/TaskCatalog";
import { TaskGenerator } from "@/components/app/TaskGenerator";
import { taskSummary, tasks } from "@/content/tasks";

export const metadata: Metadata = {
  title: "Задачи",
  description: "Каталог задач из реального кода: симптом, файл и тесты, которые падают.",
};

export default function TasksPage() {
  const summaries = tasks.map(taskSummary);
  const categoriesCount = new Set(tasks.map((task) => task.category)).size;
  const totalMinutes = tasks.reduce((sum, task) => sum + task.minutes, 0);

  return (
    <div className="mx-auto w-full max-w-5xl">
      <header>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm text-muted-foreground">Каталог</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight">Задачи</h1>
            <p className="mt-3 max-w-2xl text-muted-foreground">
              Каждая задача — один дефект с симптомом из жизни и тестами, которые проверяют
              поведение, а не совпадение с эталонным диффом. Решённая задача даёт XP и продлевает
              стрик.
            </p>
          </div>
          <TaskGenerator />
        </div>

        <dl className="mt-6 grid max-w-lg grid-cols-3 gap-4 border-t border-border/60 pt-5">
          <div>
            <dt className="text-xs text-muted-foreground">задач</dt>
            <dd className="mt-1 text-xl font-semibold tracking-tight">{tasks.length}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">тем</dt>
            <dd className="mt-1 text-xl font-semibold tracking-tight">{categoriesCount}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">минут практики</dt>
            <dd className="mt-1 text-xl font-semibold tracking-tight">{totalMinutes}</dd>
          </div>
        </dl>
      </header>

      <div className="mt-8">
        <TaskCatalog tasks={summaries} />
      </div>
    </div>
  );
}
