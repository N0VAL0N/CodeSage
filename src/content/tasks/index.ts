import { tasks } from "@/content/tasks/catalog";
import type { Task, TaskCategory, TaskSeverity } from "@/content/tasks/types";

export type {
  Task,
  TaskCase,
  TaskCategory,
  TaskFile,
  TaskGeneratedTest,
  TaskSeverity,
  TestResult,
} from "@/content/tasks/types";
export { tasks };

export const severityLabels: Record<TaskSeverity, string> = {
  critical: "критично",
  major: "важно",
  minor: "мелко",
};

export const categoryLabels: Record<TaskCategory, string> = {
  duplicates: "дубли",
  "n-plus-one": "N+1",
  async: "асинхронность",
  leak: "утечки",
  state: "состояние",
};

export function getTask(id: string): Task | undefined {
  return tasks.find((task) => task.id === id);
}

/**
 * XP за решённую задачу зависит от серьёзности дефекта: критичный
 * останавливает прод, мелкий — чистота кода. Ключ прогресса — `task:<id>`,
 * поэтому повторная зелёная проверка не начисляет XP второй раз.
 */
export const TASK_XP: Record<TaskSeverity, number> = {
  critical: 40,
  major: 30,
  minor: 20,
};

export function taskXp(severity: TaskSeverity): number {
  return TASK_XP[severity] ?? TASK_XP.minor;
}

export function taskStepKey(id: string): string {
  return `task:${id}`;
}

export interface TaskSummary {
  id: string;
  title: string;
  summary: string;
  category: TaskCategory;
  severity: TaskSeverity;
  minutes: number;
}

/** Сводка задачи для каталога: без функций-проверок, чтобы уходить в клиент. */
export function taskSummary(task: Task): TaskSummary {
  return {
    id: task.id,
    title: task.title,
    summary: task.summary,
    category: task.category,
    severity: task.severity,
    minutes: task.minutes,
  };
}
