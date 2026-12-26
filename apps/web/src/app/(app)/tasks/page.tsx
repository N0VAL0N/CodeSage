import type { Metadata } from "next";

import { GeneratedTaskList } from "@/components/app/GeneratedTaskList";
import { TaskGenerator } from "@/components/app/TaskGenerator";

export const metadata: Metadata = {
  title: "Задачи",
  description: "Личная практика: задача генерируется под уровень и стек и открывается в песочнице.",
};

/**
 * Практика без статического каталога: готовая задача собирается генератором
 * (`/api/lessons/generate`) и живёт на устройстве — сервер её не хранит.
 */
export default function TasksPage() {
  return (
    <div className="mx-auto w-full max-w-5xl">
      <header>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm text-muted-foreground">Практика</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight">Задачи</h1>
            <p className="mt-3 max-w-2xl text-muted-foreground">
              Задача собирается под уровень, стек и тему одним запросом и открывается в песочнице с
              проверками. Решённая задача даёт XP и продлевает стрик, а сами задачи живут на
              устройстве и не расходуют недельную квоту токенов.
            </p>
          </div>
          <TaskGenerator />
        </div>
      </header>

      <section className="mt-10">
        <h2 className="text-lg font-medium">Мои задачи</h2>
        <div className="mt-4">
          <GeneratedTaskList />
        </div>
      </section>
    </div>
  );
}
