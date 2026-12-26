export type TaskSeverity = "critical" | "major" | "minor";

export type TaskCategory = "duplicates" | "n-plus-one" | "async" | "leak" | "state";

export type TaskFile = {
  path: string;
  language: "javascript" | "typescript" | "tsx";
  content: string;
};

/** Проверка сгенерированной задачи: код теста исполняет браузерный раннер. */
export type TaskGeneratedTest = {
  name: string;
  code: string;
};

export type Task = {
  id: string;
  title: string;
  category: TaskCategory;
  severity: TaskSeverity;
  minutes: number;
  summary: string;
  symptom: string;
  entryFile: string;
  files: TaskFile[];
  hints: string[];
  question: string;
  /**
   * Тесты задачи. Статического каталога задач больше нет: задачи приходят из
   * генератора, поэтому проверки — строки, которые компилирует браузерный раннер.
   */
  generatedTests?: TaskGeneratedTest[];
};

export type TestResult = {
  name: string;
  status: "passed" | "failed";
  message?: string;
};
