import type { TaskGeneratedTest, TestResult } from '@codesage/content/tasks/types';
import { bundlePracticeInWorker, WasmWorkerError } from '@/lib/ide/workers/client';

import { bundlePracticeEntry, type PracticeFile } from './practice-bundle';

/**
 * Браузерный прогон сгенерированной задачи.
 *
 * `esbuild-wasm` собирает файлы задачи в CJS (как серверный проверщик скрытых
 * тестов), после чего модуль исполняется через `new Function`. Тесты получают
 * только экспорты модуля и собственный `expect`; исходники задачи в браузере —
 * учебный код, поэтому `new Function` здесь допустим. Это не серверная граница
 * безопасности: задания класса проверяются отдельно в `node:vm`.
 *
 * Сборка идёт в wasm-воркере: инициализация esbuild не блокирует страницу.
 */

const MAX_EXPORTS = 200;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatBuildFailure(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'errors' in error) {
    const errors = (
      error as { errors?: Array<{ text?: string; location?: { file?: string; line?: number } }> }
    ).errors;

    if (Array.isArray(errors) && errors.length > 0) {
      return errors
        .slice(0, 3)
        .map((item) => {
          const where = item.location?.file
            ? `${item.location.file}${item.location.line ? `:${item.location.line}` : ''}: `
            : '';
          return `${where}${item.text ?? 'ошибка сборки'}`;
        })
        .join('; ');
    }
  }

  return messageOf(error);
}

async function bundleEntry(
  files: readonly PracticeFile[],
  entryFile: string,
): Promise<string> {
  try {
    return await bundlePracticeInWorker(files, entryFile);
  } catch (error: unknown) {
    // Сломанный код задачи пересобирать в главном потоке бессмысленно: ошибка
    // будет та же, а страница зависнет ещё раз. Fallback — только для worker API.
    if (error instanceof WasmWorkerError && error.kind === 'build') throw error;

    console.warn('[Practice] wasm-воркер недоступен, собираю в главном потоке:', error);
    const { getBrowserEsbuild } = await import('@/lib/ide/compiler');
    return bundlePracticeEntry(files, entryFile, await getBrowserEsbuild());
  }
}

function mergeExports(target: Record<string, unknown>, exported: unknown): void {
  if (typeof exported !== 'object' || exported === null) return;

  let copied = 0;
  for (const [key, value] of Object.entries(exported as Record<string, unknown>)) {
    if (copied >= MAX_EXPORTS) break;
    if (key === 'default' || key === 'expect' || key.startsWith('__')) continue;

    target[key] = value;
    copied += 1;
  }
}

function formatValue(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'function') return '[function]';
  if (typeof value === 'undefined') return 'undefined';

  try {
    const text = JSON.stringify(value);
    return text.length > 300 ? `${text.slice(0, 300)}…` : text;
  } catch {
    return String(value);
  }
}

function equal(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b) return false;
  if (typeof a !== 'object' || a === null || b === null) return false;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => equal(item, b[index]));
  }

  if (Object.prototype.toString.call(a) !== Object.prototype.toString.call(b)) return false;

  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keysA = Object.keys(left);
  const keysB = Object.keys(right);
  if (keysA.length !== keysB.length) return false;

  return keysA.every(
    (key) => Object.prototype.hasOwnProperty.call(right, key) && equal(left[key], right[key]),
  );
}

function fail(message: string): never {
  const error = new Error(message);
  error.name = 'AssertionError';
  throw error;
}

function buildExpect(actual: unknown, negated = false): Record<string, unknown> {
  const api: Record<string, unknown> = {};

  function check(ok: boolean, message: string): void {
    if (ok === negated) fail((negated ? 'Не ожидалось: ' : '') + message);
  }

  api.toBe = (expected: unknown) => {
    check(Object.is(actual, expected), `ожидалось ${formatValue(expected)}, получено ${formatValue(actual)}`);
  };
  api.toEqual = (expected: unknown) => {
    check(equal(actual, expected), `ожидалось ${formatValue(expected)}, получено ${formatValue(actual)}`);
  };
  api.toStrictEqual = api.toEqual;
  api.toBeTruthy = () => check(Boolean(actual), `ожидалось истинное значение, получено ${formatValue(actual)}`);
  api.toBeFalsy = () => check(!actual, `ожидалось ложное значение, получено ${formatValue(actual)}`);
  api.toBeNull = () => check(actual === null, `ожидалось null, получено ${formatValue(actual)}`);
  api.toBeUndefined = () => check(actual === undefined, 'ожидалось undefined');
  api.toBeDefined = () => check(actual !== undefined, 'ожидалось определённое значение');
  api.toContain = (expected: unknown) => {
    const ok =
      typeof actual === 'string'
        ? actual.includes(String(expected))
        : Array.isArray(actual)
          ? actual.some((item) => equal(item, expected))
          : false;
    check(ok, `ожидалось вхождение ${formatValue(expected)}`);
  };
  api.toHaveLength = (expected: number) => {
    const length = (actual as { length?: unknown } | null)?.length;
    check(length === expected, `ожидалась длина ${expected}, получено ${formatValue(length)}`);
  };

  api.toBeGreaterThan = (expected: number) => {
    check(Number(actual) > expected, `ожидалось больше ${expected}, получено ${formatValue(actual)}`);
  };
  api.toBeGreaterThanOrEqual = (expected: number) => {
    check(Number(actual) >= expected, `ожидалось не меньше ${expected}, получено ${formatValue(actual)}`);
  };
  api.toBeLessThan = (expected: number) => {
    check(Number(actual) < expected, `ожидалось меньше ${expected}, получено ${formatValue(actual)}`);
  };
  api.toBeLessThanOrEqual = (expected: number) => {
    check(Number(actual) <= expected, `ожидалось не больше ${expected}, получено ${formatValue(actual)}`);
  };
  api.toMatch = (expected: RegExp | string) => {
    const pattern = expected instanceof RegExp ? expected : new RegExp(String(expected));
    check(
      typeof actual === 'string' && pattern.test(actual),
      `ожидалось совпадение ${String(pattern)} с ${formatValue(actual)}`,
    );
  };
  api.toThrow = (expected?: RegExp | string | (new (...args: never[]) => unknown)) => {
    if (typeof actual !== 'function') fail('toThrow принимает функцию');
    let threw = false;
    let thrown: unknown = null;

    try {
      (actual as () => unknown)();
    } catch (error) {
      threw = true;
      thrown = error;
    }

    const matches =
      expected === undefined
        ? threw
        : expected instanceof RegExp
          ? threw && expected.test(messageOf(thrown))
          : typeof expected === 'function'
            ? threw && thrown instanceof expected
            : threw && messageOf(thrown).includes(String(expected));

    check(matches, 'ожидалось исключение');
  };

  Object.defineProperty(api, 'not', {
    enumerable: true,
    get: () => buildExpect(actual, !negated),
  });

  return api;
}

function failure(name: string, message: string): TestResult {
  return { name, status: 'failed', message };
}

export async function runGeneratedTask(
  files: readonly PracticeFile[],
  entryFile: string,
  tests: readonly TaskGeneratedTest[],
): Promise<TestResult[]> {
  if (tests.length === 0) return [];

  const entry = files.find((file) => file.path === entryFile);
  if (!entry) {
    return tests.map((test) => failure(test.name, 'В задаче нет входного файла.'));
  }

  let bundled: string;
  try {
    bundled = await bundleEntry(files, entryFile);
  } catch (error: unknown) {
    const message = `Код не собрался: ${formatBuildFailure(error)}`;
    return tests.map((test) => failure(test.name, message));
  }

  const scope: Record<string, unknown> = {};

  try {
    const cjsModule = { exports: {} as Record<string, unknown> };
    const quiet = { log: () => {}, warn: () => {}, error: () => {} };
    const factory = new Function('module', 'exports', 'console', bundled);
    factory(cjsModule, cjsModule.exports, quiet);
    mergeExports(scope, cjsModule.exports.__module);
  } catch (error: unknown) {
    const message = `Код не выполнился: ${messageOf(error)}`;
    return tests.map((test) => failure(test.name, message));
  }

  const results: TestResult[] = [];

  for (const test of tests) {
    try {
      const run = new Function('expect', '__scope', `with (__scope) {\n${test.code}\n}`);
      run(buildExpect, scope);
      results.push({ name: test.name, status: 'passed' });
    } catch (error: unknown) {
      results.push(failure(test.name, messageOf(error)));
    }
  }

  return results;
}

