import type { Metadata } from "next";
import { TaskCard } from "@/components/app/TaskCard";
import { tasks } from "@/content/tasks";

export const metadata: Metadata = {
  title: "Задачи",
  description: "Каталог задач из реального кода: симптом, файл и тесты, которые падают.",
};

export default function TasksPage() {
  return (
    <div className="mx-auto w-full max-w-5xl">
      <p className="text-sm text-muted-foreground">Каталог</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Задачи</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Каждая задача — один дефект с симптомом из жизни и тестами, которые проверяют поведение, а
        не совпадение с эталонным диффом.
      </p>

      <div className="mt-10 grid gap-4 sm:grid-cols-2">
        {tasks.map((task) => (
          <TaskCard key={task.id} task={task} />
        ))}
      </div>
    </div>
  );
}
