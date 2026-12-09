export type TaskSeverity = "critical" | "major" | "minor";

export type TaskCategory = "duplicates" | "n-plus-one" | "async" | "leak" | "state";

export type TaskFile = {
  path: string;
  language: "javascript";
  content: string;
};

/** Проверка задачи: бросает исключение, если поведение неверное. */
export type TaskCase = {
  name: string;
  run: (module: Record<string, unknown>) => void | Promise<void>;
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
  /** Имена, которые файл решения обязан экспортировать. */
  exports: string[];
  files: TaskFile[];
  cases: TaskCase[];
  hints: string[];
  question: string;
};

export type TestResult = {
  name: string;
  status: "passed" | "failed";
  message?: string;
};
