import type { TaskGeneratedTest, TestResult } from '@/content/tasks/types';
import { resolveModuleRequest } from '@/lib/classes/module-resolver';
import { getBrowserEsbuild } from '@/lib/ide/compiler';

/**
 * Браузерный прогон сгенерированной задачи.
 *
 * `esbuild-wasm` собирает файлы задачи в CJS (как серверный проверщик скрытых
 * тестов), после чего модуль исполняется через `new Function`. Тесты получают
 * только экспорты модуля и собственный `expect`; исходники задачи в браузере —
 * учебный код, поэтому `new Function` здесь допустим. Это не серверная граница
 * безопасности: задания класса проверяются отдельно в `node:vm`.
 */

interface PracticeFile {
  path: string;
  content: string;
}

const ENTRY = '__codesage_practice_entry__.ts';
const MAX_EXPORTS = 200;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function extensionOf(path: string): string {
  return path.split('.').pop()?.toLowerCase() ?? '';
}

function loaderFor(path: string): 'tsx' | 'ts' | 'jsx' | 'js' | 'json' | null {
  const ext = extensionOf(path);
  if (ext === 'tsx') return 'tsx';
  if (ext === 'ts' || ext === 'mts' || ext === 'cts') return 'ts';
  if (ext === 'jsx') return 'jsx';
  if (ext === 'js' || ext === 'mjs' || ext === 'cjs') return 'js';
  if (ext === 'json') return 'json';
  return null;
}

/** Заглушки React: тесты проверяют чистые функции, а не рендер. */
function stubSource(request: string): string {
  if (request === 'react') {
    return `
const React = {
  Fragment: 'Fragment',
  createElement: function (type, props) {
    var children = Array.prototype.slice.call(arguments, 2);
    return { type: type, props: Object.assign({}, props, { children: children }) };
  },
  useState: function (value) { return [value, function () {}]; },
  useEffect: function () {},
  useMemo: function (factory) { return factory(); },
  useRef: function (value) { return { current: value }; },
};
module.exports = React;
module.exports.default = React;
`;
  }

  if (request === 'react/jsx-runtime' || request === 'react/jsx-dev-runtime') {
    return `
function jsx(type, props, key) { return { type: type, props: props, key: key }; }
module.exports = { jsx: jsx, jsxs: jsx, jsxDEV: jsx, Fragment: 'Fragment' };
`;
  }

  return `
module.exports = {
  createRoot: function () { return { render: function () {}, unmount: function () {} }; },
  render: function () {},
  createPortal: function (node) { return node; },
};
`;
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
  const esbuild = await getBrowserEsbuild();
  const byPath = new Map(files.map((file) => [file.path, file]));
  const entry = `import * as __module from ${JSON.stringify(`./${entryFile}`)};\nexport { __module };`;

  const result = await esbuild.build({
    stdin: {
      contents: entry,
      loader: 'ts',
      resolveDir: '',
      sourcefile: ENTRY,
    },
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'neutral',
    target: 'es2020',
    jsx: 'automatic',
    logLevel: 'silent',
    plugins: [
      {
        name: 'codesage-practice',
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            const request = args.path;

            if (
              /^react(\/jsx-(dev-)?runtime)?$/.test(request) ||
              /^react-dom(\/client)?$/.test(request)
            ) {
              return { path: request, namespace: 'stub' };
            }

            const resolved = resolveModuleRequest(args.importer, request, (candidate) =>
              byPath.has(candidate),
            );
            if (resolved) return { path: resolved, namespace: 'vfs' };

            return { errors: [{ text: `Не найден модуль: ${request}` }] };
          });

          build.onLoad({ filter: /.*/, namespace: 'vfs' }, (args) => {
            const source = byPath.get(args.path);
            if (!source) return { errors: [{ text: `Файл не найден: ${args.path}` }] };

            const ext = extensionOf(args.path);
            if (ext === 'css' || ext === 'md' || ext === 'html') {
              return { contents: 'module.exports = {};', loader: 'js' };
            }

            const loader = loaderFor(args.path);
            if (!loader) return { errors: [{ text: `Формат не исполняется: ${args.path}` }] };
            return { contents: source.content, loader };
          });

          build.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({
            contents: stubSource(args.path),
            loader: 'js',
          }));
        },
      },
    ],
  });

  const output = result.outputFiles?.[0];
  if (!output) throw new Error('esbuild не вернул JavaScript для задачи');
  return output.text;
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

