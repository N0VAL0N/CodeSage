"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { TaskWorkspace } from "@/components/app/TaskWorkspace";
import { buttonVariants } from "@/components/ui/button";
import {
  generatedTaskToTask,
  loadGeneratedTask,
  type GeneratedTaskRecord,
} from "@/lib/client/generated-tasks";
import { cn } from "@/lib/utils";

/**
 * Песочница сгенерированной задачи.
 *
 * Задача лежит в localStorage, поэтому страница сначала рисует «загружаем», а
 * после гидратации подставляет файлы. Так серверный HTML и клиент совпадают, а
 * задача не требует ни записи в БД, ни отдельного API-роута для чтения.
 */
export function GeneratedTaskWorkspace({ taskId }: { taskId: string }) {
  const [record, setRecord] = useState<GeneratedTaskRecord | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;

    void Promise.resolve().then(() => {
      if (!cancelled) setRecord(loadGeneratedTask(taskId));
    });

    return () => {
      cancelled = true;
    };
  }, [taskId]);

  const task = useMemo(() => (record ? generatedTaskToTask(record) : null), [record]);

  if (record === undefined) {
    return <p className="text-sm text-muted-foreground">Загружаем задачу…</p>;
  }

  if (!record || !task) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <p className="text-sm text-muted-foreground">Задача не найдена</p>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">
          Сгенерированная задача не сохранилась на устройстве
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Задачи личной практики живут в localStorage: после очистки данных браузера или в другом
          браузере их нужно сгенерировать заново.
        </p>
        <Link href="/tasks" className={cn(buttonVariants({ size: "lg" }), "mt-6 h-10 px-5")}>
          Сгенерировать новую задачу
        </Link>
      </div>
    );
  }

  return (
    <TaskWorkspace
      task={task}
      backHref="/tasks"
      backLabel="← К задачам и генератору"
    />
  );
}
