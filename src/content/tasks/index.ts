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
