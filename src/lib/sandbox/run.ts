import type { Task, TestResult } from "@/content/tasks/types";

/**
 * Локальный раннер задач: выполняет код прямо в браузере и прогоняет кейсы.
 * Временная замена полноценному WebContainer-рантайму — интерфейс (runTaskTests)
 * остаётся тем же, когда появится настоящий запуск тестов.
 */

const EXPORT_PATTERN = /^export\s+(async\s+function|function|const|let|class)\b/gm;

function toEvaluable(code: string): string {
  return code.replace(EXPORT_PATTERN, "$1");
}

function evaluate(task: Task, code: string): Record<string, unknown> {
  const body = toEvaluable(code);
  const shape = task.exports
    .map((name) => `${name}: typeof ${name} === "undefined" ? undefined : ${name}`)
    .join(", ");
  const factory = new Function(`"use strict";\n${body}\nreturn { ${shape} };`);

  return factory() as Record<string, unknown>;
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function failAll(task: Task, message: string): TestResult[] {
  return task.cases.map((testCase) => ({
    name: testCase.name,
    status: "failed" as const,
    message,
  }));
}

export async function runTaskTests(task: Task, code: string): Promise<TestResult[]> {
  let exported: Record<string, unknown>;

  try {
    exported = evaluate(task, code);
  } catch (error) {
    return failAll(task, `Код не выполнился: ${toMessage(error)}`);
  }

  const missing = task.exports.filter((name) => typeof exported[name] === "undefined");

  if (missing.length > 0) {
    return failAll(task, `Не найдены экспорты: ${missing.join(", ")}`);
  }

  const results: TestResult[] = [];

  for (const testCase of task.cases) {
    try {
      await testCase.run(exported);
      results.push({ name: testCase.name, status: "passed" });
    } catch (error) {
      results.push({ name: testCase.name, status: "failed", message: toMessage(error) });
    }
  }

  return results;
}
