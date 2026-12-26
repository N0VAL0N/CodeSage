import path from 'node:path';
import { createContext, runInContext } from 'node:vm';

import type { AssignmentFile, HiddenTest } from '@/lib/classes/assignment-logic';
import { resolveModuleRequest } from '@/lib/classes/module-resolver';
import type { HiddenTestResult } from '@/lib/classes/test-results';
import { TEST_PRELUDE } from '@/lib/server/test-prelude';

/**
 * Исполнение скрытых тестов на сервере.
 *
 * `esbuild-wasm` собирает каждый файл сдачи в CJS (types + JSX), но не запускает
 * его: код исполняется в `node:vm` без `require`, `process` и без функций из
 * основного realm. Наружу из песочницы уходят только результаты тестов.
 *
 * Почему не `npm test`: на сервере нет Node-процесса под студенческий проект и
 * нельзя ставить его зависимости. Почему не `new Function` в хосте: из него
 * через `constructor` достаётся `process`. `vm` + запрет генерации кода даёт
 * таймаут и хотя бы базовую изоляцию для MVP.
 */

const ENTRY = '__codesage_entry__.ts';
const MODULE_TIMEOUT_MS = 1_500;
const TEST_TIMEOUT_MS = 1_000;
const TOTAL_TIMEOUT_MS = 6_000;
/** Модуль не должен заваливать тестовый scope тысячами имён. */
const MAX_EXPORTS_PER_FILE = 200;

/**
 * Контекст модуля: только CJS-обвязка и заглушка консоли. Ни `expect`, ни
 * `__scope` здесь нет — студенческий код не должен видеть harness.
 */
const MODULE_PRELUDE = `
var console = { log: function () {}, warn: function () {}, error: function () {} };
var module = { exports: {} };
var exports = module.exports;
`;

const CODE_EXTENSIONS = new Set(['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs']);

export type HiddenTestRunnerErrorCode = 'unavailable';

export class HiddenTestRunnerError extends Error {
  readonly code: HiddenTestRunnerErrorCode;

  constructor(code: HiddenTestRunnerErrorCode, message: string) {
    super(message);
    this.name = 'HiddenTestRunnerError';
    this.code = code;
  }
}

export interface HiddenTestRun {
  tests: HiddenTestResult[];
  passed: boolean;
  notes: string[];
}

type EsbuildApi = typeof import('esbuild-wasm');

let esbuildPromise: Promise<EsbuildApi> | null = null;

/**
 * Каталог приложения. В dev/vitest это `apps/web`, на Vercel — Root Directory:
 * лаунчер (`___next_launcher.cjs`) делает `process.chdir(__dirname)`, поэтому
 * `process.cwd()` и там указывает на приложение.
 */
function appDir(): string {
  return process.cwd();
}

/**
 * Копия esbuild-wasm внутри приложения (`apps/web/.runtime/esbuild-wasm`, её
 * делает `scripts/sync-wasm.js`). Нужна на Vercel: пакет читает `esbuild.wasm` и
 * `wasm_exec_node.js` из своего каталога в рантайме, а в serverless-бандл эти
 * файлы попадают только из копии внутри проекта (см. `outputFileTracingIncludes`
 * в `next.config.ts`).
 */
function runtimeEsbuildEntry(): string {
  return path.join(appDir(), '.runtime', 'esbuild-wasm', 'lib', 'main.js');
}

/** Сначала копия из `.runtime`, иначе обычный пакет из node_modules. */
async function loadEsbuildModule(): Promise<EsbuildApi> {
  const entry = runtimeEsbuildEntry();
  const { existsSync } = await import('node:fs');

  if (existsSync(entry)) {
    // require по абсолютному пути переменной: сборщик не трогает такой вызов.
    const { createRequire } = await import('node:module');
    const requireFromApp = createRequire(path.join(appDir(), 'package.json'));
    return requireFromApp(entry) as EsbuildApi;
  }

  return import('esbuild-wasm');
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function alreadyInitialized(error: unknown): boolean {
  return /more than once|already been called|already initialized/i.test(messageOf(error));
}

/** Один инстанс wasm на процесс: повторный `initialize` в dev/HMR отвечает ошибкой. */
async function getEsbuild(): Promise<EsbuildApi> {
  if (!esbuildPromise) {
    esbuildPromise = loadEsbuildModule()
      .then(async (mod) => {
        try {
          await mod.initialize({});
        } catch (error: unknown) {
          if (!alreadyInitialized(error)) throw error;
        }
        return mod;
      })
      .catch((error: unknown) => {
        esbuildPromise = null;
        throw new HiddenTestRunnerError(
          'unavailable',
          `Проверка скрытых тестов недоступна: не удалось загрузить esbuild-wasm (${messageOf(error)}).`,
        );
      });
  }

  return esbuildPromise;
}

function extensionOf(path: string): string {
  return path.split('.').pop()?.toLowerCase() ?? '';
}

function isCodeFile(path: string): boolean {
  return CODE_EXTENSIONS.has(extensionOf(path));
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

/** Заглушки React: тестируем функции и данные, а не рендер в браузере. */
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

async function bundleFile(
  esbuild: EsbuildApi,
  file: AssignmentFile,
  byPath: Map<string, AssignmentFile>,
): Promise<string> {
  const entry = `import * as __module from ${JSON.stringify(`./${file.path}`)};\nexport { __module };`;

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
        name: 'codesage-submission',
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

  // esbuild со stdin пишет результат в `<stdout>`, а не в `*.js`: берём первый
  // output, иначе проверка молча превращалась бы в «esbuild не вернул JS».
  const output = result.outputFiles?.[0];
  if (!output) throw new Error('esbuild не вернул JavaScript для сдачи');

  return output.text;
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

function timeoutMessage(error: unknown, timeoutMs: number): string {
  const message = messageOf(error);
  if (/timed out|Script execution timed out/i.test(message)) {
    return `Проверка заняла больше ${timeoutMs} мс (возможен бесконечный цикл).`;
  }
  return message.length > 800 ? `${message.slice(0, 800)}…` : message;
}

function failure(name: string, message: string, durationMs = 0): HiddenTestResult {
  return { name, status: 'failed', message, durationMs };
}

function baseName(path: string): string {
  const file = path.split('/').pop() ?? path;
  return file.replace(/\.[^.]+$/, '');
}

/**
 * Переносит экспорты модуля в тестовый scope. Вызывается из хоста, но значения
 * берутся из namespace-объекта esbuild — это функции из контекста модуля, а не
 * из тестового контекста. Студент не может подменить `expect`: его контекст
 * harness не содержит.
 */
function mergeExports(
  target: Record<string, unknown>,
  exported: unknown,
  path: string,
): void {
  if (typeof exported !== 'object' || exported === null) return;

  const source = exported as Record<string, unknown>;
  let copied = 0;

  for (const [key, value] of Object.entries(source)) {
    if (copied >= MAX_EXPORTS_PER_FILE) break;
    if (key === 'default' || key === 'expect' || key.startsWith('__')) continue;
    if (key in target) continue;

    target[key] = value;
    copied += 1;
  }

  const fallback = source.default;
  if (fallback !== undefined) {
    const name = baseName(path);
    if (!(name in target)) target[name] = fallback;
  }
}

/**
 * Компилирует и прогоняет тесты. Ошибка esbuild-wasm — `unavailable` (не вина
 * студента, роут ответит 503); ошибка в коде сдачи — обычный failed-тест (422).
 */
export async function runHiddenTests(
  files: readonly AssignmentFile[],
  tests: readonly HiddenTest[],
): Promise<HiddenTestRun> {
  if (tests.length === 0) return { tests: [], passed: true, notes: [] };

  const byPath = new Map(files.map((file) => [file.path, file]));
  const codeFiles = files.filter((file) => isCodeFile(file.path));

  if (codeFiles.length === 0) {
    return {
      tests: tests.map((test) => failure(test.name, 'В сдаче нет исполняемых файлов: нечего проверять.')),
      passed: false,
      notes: ['В сдаче нет .ts/.tsx/.js/.jsx файлов.'],
    };
  }

  const esbuild = await getEsbuild();
  // Тестовый контекст и контексты модулей разделены: студенческий код не видит
  // `expect`, `__scope` и не может подменить проверки.
  const testContext = createContext({}, { codeGeneration: { strings: false, wasm: false } });
  runInContext(TEST_PRELUDE, testContext, { timeout: MODULE_TIMEOUT_MS, filename: 'prelude' });
  const scope = runInContext('__scope', testContext, {
    timeout: 200,
    filename: 'scope',
  }) as Record<string, unknown>;

  const notes: string[] = [];
  const deadline = Date.now() + TOTAL_TIMEOUT_MS;

  for (const file of codeFiles) {
    if (Date.now() >= deadline) {
      notes.push('Сборка сдачи остановлена: превышен общий лимит времени.');
      break;
    }

    try {
      const bundled = await bundleFile(esbuild, file, byPath);
      const moduleContext = createContext({}, { codeGeneration: { strings: false, wasm: false } });
      runInContext(MODULE_PRELUDE, moduleContext, {
        timeout: 200,
        filename: `${file.path}:prelude`,
      });
      runInContext(bundled, moduleContext, {
        timeout: MODULE_TIMEOUT_MS,
        filename: file.path,
      });

      const exported = runInContext('module.exports.__module', moduleContext, {
        timeout: 200,
        filename: `${file.path}:exports`,
      });
      mergeExports(scope, exported, file.path);
    } catch (error: unknown) {
      notes.push(`${file.path}: ${formatBuildFailure(error)}`);
    }
  }

  const results: HiddenTestResult[] = [];

  for (const test of tests) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      results.push(failure(test.name, 'Общий лимит времени на проверку исчерпан.'));
      continue;
    }

    const started = Date.now();
    const timeout = Math.min(TEST_TIMEOUT_MS, remaining);
    const wrapper = `(function () {\n  with (__scope) {\n${test.code}\n  }\n})();`;

    try {
      const returned = runInContext(wrapper, testContext, { timeout, filename: test.name });
      if (typeof (returned as PromiseLike<unknown> | null)?.then === 'function') {
        results.push(failure(test.name, 'Асинхронные тесты не поддерживаются: уберите await.'));
        continue;
      }

      results.push({ name: test.name, status: 'passed', durationMs: Date.now() - started });
    } catch (error: unknown) {
      results.push(failure(test.name, timeoutMessage(error, timeout), Date.now() - started));
    }
  }

  return {
    tests: results,
    passed: results.every((test) => test.status === 'passed'),
    notes,
  };
}

/** Только для тестов: останавливает дочерний процесс esbuild, иначе Vitest ждёт его. */
export async function shutdownHiddenTestCompiler(): Promise<void> {
  const current = esbuildPromise;
  esbuildPromise = null;
  if (!current) return;

  try {
    const esbuild = await current;
    await esbuild.stop();
  } catch {
    // уже остановлен
  }
}

