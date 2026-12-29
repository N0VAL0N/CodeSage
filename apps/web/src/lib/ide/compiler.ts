// Именно browser-сборка: lib/main.js тянет node-бинарь esbuild через
// child_process, и Turbopack не может его зарезолвить (build падал на этом).
import * as esbuild from 'esbuild-wasm/lib/browser.js';

import type { BuildResult } from './build-result';
import { previewCdnUrl } from './preview-cdn';
import { loaderFor, resolveVfsRequest, type VfsFileReader } from './resolve';

let isInitialized = false;
/**
 * Один и тот же промис на всех вызывающих. Без него два параллельных init
 * (гонка `ensureEngine` + StrictMode в dev) вызывают `esbuild.initialize`
 * дважды, и wasm отвечает «Cannot call initialize more than once».
 */
let initPromise: Promise<void> | null = null;

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * HMR в dev перезагружает модуль, но wasm-инстанс esbuild живёт в window —
 * значит `initialize` уже был. Это не ошибка: переиспользуем готовый инстанс.
 */
function alreadyInitialized(error: unknown): boolean {
  return /more than once|already been called|already initialized/i.test(toMessage(error));
}

/**
 * esbuild-wasm живёт в браузере: на сервере нет ни wasm-модуля, ни DOM.
 * Воркер — тоже браузерное окружение, просто без `window`; старая проверка
 * отправляла его в ошибку, и изоляция молча падала обратно на главный поток.
 */
function assertBrowser(context: string) {
  // В воркере есть `self`, но нет `window` и `document`; в Node нет ни одного.
  const isWorker = typeof self !== 'undefined' && typeof document === 'undefined';
  if (typeof window === 'undefined' && !isWorker) {
    throw new Error(`${context} доступна только в браузере (esbuild-wasm)`);
  }
}

export async function initCompiler(): Promise<void> {
  if (isInitialized) return;
  assertBrowser('Сборка проекта');

  if (!initPromise) {
    initPromise = runInit().catch((error: unknown) => {
      // Неудачный старт не залипает: следующая сборка попробует ещё раз.
      initPromise = null;
      throw error;
    });
  }

  await initPromise;
}

/**
 * Тот же wasm-инстанс для песочницы задач: раннеру сгенерированных тестов нужен
 * `esbuild.build`, но повторный `initialize` в браузере запрещён. Поэтому все
 * потребители проходят через один `initCompiler`.
 */
export async function getBrowserEsbuild(): Promise<typeof esbuild> {
  await initCompiler();
  return esbuild;
}

async function runInit(): Promise<void> {
  try {
    await esbuild.initialize({
      wasmURL: '/esbuild/esbuild.wasm', // Локальный путь
    });
    console.log('[Compiler] esbuild-wasm загружен');
  } catch (error: unknown) {
    if (!alreadyInitialized(error)) {
      console.error('[Compiler] Ошибка загрузки esbuild:', error);
      throw error;
    }
    console.log('[Compiler] esbuild-wasm уже инициализирован — переиспользуем инстанс');
  }

  isInitialized = true;
}

export async function buildProject(
  vfs: VfsFileReader,
  entryPoint: string = 'src/main.tsx',
): Promise<BuildResult> {
  await initCompiler();

  try {
    const result = await esbuild.build({
      entryPoints: [entryPoint],
      bundle: true, // Собираем все файлы в один
      write: false, // Не пишем на диск, отдаем результат в память
      // outdir нужен, чтобы esbuild дал output-файлам расширения `.js` и `.css`.
      // Диск не трогаем: write: false держит результат в памяти.
      outdir: 'preview',
      format: 'esm',
      target: 'es2020',
      jsx: 'automatic',
      // ПЛАГИН ДЛЯ ЧТЕНИЯ ИЗ ВИРТУАЛЬНОЙ FS И CDN
      plugins: [
        {
          name: 'vfs-resolver',
          setup(build) {
            // 1. React и react-dom не бандлим: помечаем внешними и отдаём esm.sh,
            // iframe подтянет их нативным ESM-импортом. Версия закреплена
            // (`previewCdnUrl`): без редиректа браузер кэширует модули сам.
            build.onResolve({ filter: /^react$/ }, () => ({
              path: previewCdnUrl('react'),
              external: true,
            }));
            build.onResolve({ filter: /^react\/jsx-runtime$/ }, () => ({
              path: previewCdnUrl('react', 'jsx-runtime'),
              external: true,
            }));
            build.onResolve({ filter: /^react\/jsx-dev-runtime$/ }, () => ({
              path: previewCdnUrl('react', 'jsx-dev-runtime'),
              external: true,
            }));
            build.onResolve({ filter: /^react-dom\/client$/ }, () => ({
              path: previewCdnUrl('react-dom', 'client'),
              external: true,
            }));
            build.onResolve({ filter: /^https?:\/\// }, (args) => ({
              path: args.path,
              external: true,
            }));

            // 2. Все остальные импорты ищем в VFS: './App' может быть App.tsx,
            // App.ts или App/index.tsx — перебираем варианты, а не гадаем.
            build.onResolve({ filter: /.*/ }, (args) => {
              if (args.namespace === 'vfs' && !args.path.startsWith('.')) return;

              const found = resolveVfsRequest(vfs, args.importer, args.path);
              if (!found) {
                return { errors: [{ text: `Не найден модуль: ${args.path}` }] };
              }

              return { path: found, namespace: 'vfs' };
            });

            // 3. Загружаем файлы из VFS
            build.onLoad({ filter: /.*/, namespace: 'vfs' }, (args) => {
              const content = vfs.readFile(args.path);
              if (content === null) return { errors: [{ text: `Файл не найден: ${args.path}` }] };

              // CSS отдаём esbuild как CSS: он сам вынесет его в отдельный
              // output, а `createPreviewHtml` вставит стили в iframe.
              return {
                contents: content,
                loader: loaderFor(args.path),
              };
            });
          },
        },
      ],
    });

    // esbuild кладёт JS и CSS в разные output-файлы. Порядок не гарантирован,
    // поэтому ищем по расширению, а JS берём первым не-CSS файлом как fallback.
    const outputs = result.outputFiles ?? [];
    const cssFile = outputs.find((file) => file.path.endsWith('.css'));
    const jsFile = outputs.find((file) => /\.(?:mjs|cjs|js)$/.test(file.path));
    const js = jsFile?.text ?? outputs.find((file) => file !== cssFile)?.text ?? '';
    const css = cssFile?.text ?? '';

    return { js, css };
  } catch (error: unknown) {
    console.error('[Compiler Error]', error);
    throw new Error(toMessage(error) || 'Ошибка сборки');
  }
}