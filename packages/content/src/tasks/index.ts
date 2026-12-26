import type { TaskCategory, TaskSeverity } from "./types";

/**
 * Контент задач — только справочники и правила: сами задачи генерирует
 * `/api/lessons/generate` и хранит устройство (`generated-tasks.ts`).
 */
export type {
  Task,
  TaskCategory,
  TaskFile,
  TaskGeneratedTest,
  TaskSeverity,
  TestResult,
} from "./types";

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
