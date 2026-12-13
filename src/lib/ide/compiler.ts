// Именно browser-сборка: lib/main.js тянет node-бинарь esbuild через
// child_process, и Turbopack не может его зарезолвить (build падал на этом).
import * as esbuild from 'esbuild-wasm/lib/browser.js';
import { cssInjectionModule } from './css';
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

export async function buildProject(vfs: VfsFileReader, entryPoint: string = 'src/main.tsx'): Promise<string> {
  await initCompiler();

  try {
    const result = await esbuild.build({
      entryPoints: [entryPoint],
      bundle: true, // Собираем все файлы в один
      write: false, // Не пишем на диск, отдаем результат в память
      format: 'esm',
      target: 'es2020',
      jsx: 'automatic',
      // ПЛАГИН ДЛЯ ЧТЕНИЯ ИЗ ВИРТУАЛЬНОЙ FS И CDN
      plugins: [
        {
          name: 'vfs-resolver',
          setup(build) {
            // 1. React и react-dom не бандлим: помечаем внешними и отдаём esm.sh,
            // iframe подтянет их нативным ESM-импортом.
            build.onResolve({ filter: /^react$/ }, () => ({
              path: 'https://esm.sh/react@18',
              external: true,
            }));
            build.onResolve({ filter: /^react\/jsx-runtime$/ }, () => ({
              path: 'https://esm.sh/react@18/jsx-runtime',
              external: true,
            }));
            build.onResolve({ filter: /^react\/jsx-dev-runtime$/ }, () => ({
              path: 'https://esm.sh/react@18/jsx-dev-runtime',
              external: true,
            }));
            build.onResolve({ filter: /^react-dom\/client$/ }, () => ({
              path: 'https://esm.sh/react-dom@18/client',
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

              // CSS-файл не может стать отдельным output: предпросмотр — это
              // один инлайн-бандл. Оборачиваем стили в JS-модуль с побочным
              // эффектом, чтобы `import "./styles.css"` работал как обычно.
              if (args.path.toLowerCase().endsWith('.css')) {
                return {
                  contents: cssInjectionModule(args.path, content),
                  loader: 'js',
                };
              }

              return {
                contents: content,
                loader: loaderFor(args.path),
              };
            });
          },
        },
      ],
    });

    // Возвращаем собранный код
    const code = result.outputFiles?.[0]?.text || '';
    return code;
  } catch (error: unknown) {
    console.error('[Compiler Error]', error);
    throw new Error(toMessage(error) || 'Ошибка сборки');
  }
}