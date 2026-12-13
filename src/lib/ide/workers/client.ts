import { EMPTY_BUILD_RESULT, type BuildResult } from '../build-result';
import type { CodeSymbol } from '../index/symbols';
import type {
  WasmSourceFile,
  WasmWorkerReply,
  WasmWorkerRequest,
  WasmWorkerValue,
} from './protocol';

/**
 * Мост к wasm/esbuild-воркеру.
 *
 * Сборка проекта и разбор символов раньше жили в главном потоке: первый
 * предпросмотр загружал esbuild-wasm (~13 МБ) и блокировал интерфейс, а
 * `find_symbol` парсил каждый изменённый файл прямо во время клика. Воркер
 * оставляет тяжёлый wasm в отдельном потоке; при недоступности worker API
 * вызывающий код откатывается на старый путь в главном потоке.
 */

export type WasmWorkerErrorKind = 'build' | 'worker' | 'unavailable';

export class WasmWorkerError extends Error {
  constructor(
    message: string,
    readonly kind: WasmWorkerErrorKind,
  ) {
    super(message);
    this.name = 'WasmWorkerError';
  }
}

interface PendingRequest {
  resolve: (value: WasmWorkerValue) => void;
  reject: (error: WasmWorkerError) => void;
  timer: ReturnType<typeof setTimeout>;
}

const COMPILE_TIMEOUT_MS = 30_000;
const SYMBOLS_TIMEOUT_MS = 10_000;

const pending = new Map<number, PendingRequest>();
let worker: Worker | null = null;
let unavailable: string | null = null;
let nextId = 1;

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isBuildResult(value: WasmWorkerValue): value is BuildResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'js' in value &&
    'css' in value
  );
}

function rejectAll(kind: WasmWorkerErrorKind, message: string): void {
  for (const request of pending.values()) {
    clearTimeout(request.timer);
    request.reject(new WasmWorkerError(message, kind));
  }
  pending.clear();
}

/** Останавливает воркер и запоминает причину: повторять сломанный старт бессмысленно. */
function disableWorker(message: string): void {
  unavailable = message;
  const current = worker;
  worker = null;

  if (current) {
    current.removeEventListener('message', onMessage);
    current.removeEventListener('error', onError);
    current.removeEventListener('messageerror', onMessageError);
    current.terminate();
  }

  rejectAll('worker', message);
}

function onMessage(event: MessageEvent<WasmWorkerReply>): void {
  const reply = event.data;
  if (!reply || typeof reply.id !== 'number') return;

  const request = pending.get(reply.id);
  if (!request) return;

  pending.delete(reply.id);
  clearTimeout(request.timer);

  if (reply.ok) {
    request.resolve(reply.value);
    return;
  }

  // Ошибка сборки — это код пользователя, а не поломка воркера: fallback
  // пересобирал бы тот же сломанный проект и только удваивал время ответа.
  request.reject(new WasmWorkerError(reply.error, reply.kind));
}

function onError(event: ErrorEvent): void {
  disableWorker(event.message || 'wasm-воркер завершился с ошибкой');
}

function onMessageError(): void {
  disableWorker('wasm-воркер вернул несериализуемый ответ');
}

function getWorker(): Worker | null {
  if (unavailable) return null;
  if (worker) return worker;
  if (typeof Worker === 'undefined') {
    unavailable = 'Worker API недоступен в этом окружении';
    return null;
  }

  try {
    // URL должен быть литералом: бандлер статически собирает отдельный чанк.
    worker = new Worker(new URL('./wasm.worker.ts', import.meta.url), { type: 'module' });
  } catch (error: unknown) {
    unavailable = `Не удалось запустить wasm-воркер: ${toMessage(error)}`;
    return null;
  }

  worker.addEventListener('message', onMessage);
  worker.addEventListener('error', onError);
  worker.addEventListener('messageerror', onMessageError);
  return worker;
}

function run(job: WasmWorkerRequest['job'], timeoutMs: number): Promise<WasmWorkerValue> {
  const target = getWorker();
  if (!target) {
    return Promise.reject(
      new WasmWorkerError(unavailable ?? 'wasm-воркер недоступен', 'unavailable'),
    );
  }

  const id = nextId;
  nextId += 1;

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      disableWorker(`wasm-воркер не ответил за ${Math.round(timeoutMs / 1000)} с`);
    }, timeoutMs);

    pending.set(id, { resolve, reject, timer });

    try {
      target.postMessage({ id, job } satisfies WasmWorkerRequest);
    } catch (error: unknown) {
      clearTimeout(timer);
      pending.delete(id);
      reject(new WasmWorkerError(`Не удалось отправить задачу воркеру: ${toMessage(error)}`, 'worker'));
    }
  });
}

/** Собирает проект в воркере и возвращает ESM-бандл и вынесенный CSS. */
export async function compileProjectInWorker(
  files: readonly WasmSourceFile[],
  entryPoint: string,
): Promise<BuildResult> {
  const value = await run({ kind: 'compile', files: [...files], entryPoint }, COMPILE_TIMEOUT_MS);
  return isBuildResult(value) ? value : EMPTY_BUILD_RESULT;
}

/** Собирает код личной практики в CJS для `new Function` в главном потоке. */
export async function bundlePracticeInWorker(
  files: readonly WasmSourceFile[],
  entryFile: string,
): Promise<string> {
  const value = await run({ kind: 'practice', files: [...files], entryFile }, COMPILE_TIMEOUT_MS);
  return typeof value === 'string' ? value : '';
}

/** Разбирает один файл в воркере: main thread не трогает tree-sitter wasm. */
export async function parseSymbolsInWorker(
  file: WasmSourceFile,
): Promise<CodeSymbol[]> {
  const value = await run({ kind: 'symbols', file }, SYMBOLS_TIMEOUT_MS);
  return Array.isArray(value) ? value : [];
}
