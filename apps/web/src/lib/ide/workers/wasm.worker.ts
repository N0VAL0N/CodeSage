import type { BuildResult } from '../build-result';
import type { CodeSymbol } from '../index/symbols';
import type {
  WasmSourceFile,
  WasmWorkerJob,
  WasmWorkerReply,
  WasmWorkerRequest,
  WasmWorkerValue,
} from './protocol';

/**
 * Отдельный поток для wasm-сборки и tree-sitter.
 *
 * Здесь нет DOM и React: приходят только исходники, уходят JS+CSS предпросмотра
 * или список символов. esbuild и грамматики загружаются лениво при первой
 * задаче, поэтому открытие воркспейса не скачивает wasm заранее.
 */

/** Ошибка кода пользователя: её не нужно повторять в главном потоке. */
class BuildFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BuildFailure';
  }
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function vfsFrom(files: readonly WasmSourceFile[]) {
  const byPath = new Map(files.map((file) => [file.path, file.content]));

  return {
    readFile(path: string): string | null {
      const content = byPath.get(path);
      return content === undefined ? null : content;
    },
    isFile(path: string): boolean {
      return byPath.has(path);
    },
  };
}

/**
 * Инициализация wasm и сборка разделены нарочно.
 *
 * `initCompiler`/`getBrowserEsbuild` грузят esbuild-wasm из public. Если это
 * упало, сломан воркер, а не код пользователя: клиент должен уйти на главный
 * поток. Ошибку самого `build` наоборот повторять нельзя — она будет той же.
 */
async function compileProject(
  job: Extract<WasmWorkerJob, { kind: 'compile' }>,
): Promise<BuildResult> {
  const { initCompiler, buildProject } = await import('../compiler');
  await initCompiler();

  try {
    const result = await buildProject(vfsFrom(job.files), job.entryPoint);
    if (!result.js) throw new BuildFailure('esbuild вернул пустой бандл');
    return result;
  } catch (error: unknown) {
    throw error instanceof BuildFailure ? error : new BuildFailure(toMessage(error));
  }
}

async function bundlePractice(job: Extract<WasmWorkerJob, { kind: 'practice' }>): Promise<string> {
  const [{ getBrowserEsbuild }, { bundlePracticeEntry }] = await Promise.all([
    import('../compiler'),
    import('../../sandbox/practice-bundle'),
  ]);
  const esbuild = await getBrowserEsbuild();

  try {
    return await bundlePracticeEntry(job.files, job.entryFile, esbuild);
  } catch (error: unknown) {
    throw new BuildFailure(toMessage(error));
  }
}

async function parseSymbols(job: Extract<WasmWorkerJob, { kind: 'symbols' }>): Promise<CodeSymbol[]> {
  const { parseFileSymbols } = await import('../index/symbols');
  return parseFileSymbols(job.file.path, job.file.content);
}

async function execute(job: WasmWorkerJob): Promise<WasmWorkerValue> {
  switch (job.kind) {
    case 'compile':
      return compileProject(job);
    case 'practice':
      return bundlePractice(job);
    case 'symbols':
      return parseSymbols(job);
  }
}

const scope = globalThis as unknown as {
  postMessage: (message: WasmWorkerReply) => void;
  onmessage: ((event: MessageEvent<WasmWorkerRequest>) => void) | null;
};

scope.onmessage = (event) => {
  const request = event.data;
  if (!request || typeof request.id !== 'number' || !request.job) return;

  void execute(request.job)
    .then((value) => {
      scope.postMessage({ id: request.id, ok: true, value });
    })
    .catch((error: unknown) => {
      // Импорт esbuild/грамматики падает до выполнения работы — это поломка
      // воркера, и клиент должен попробовать главный поток.
      const kind = error instanceof BuildFailure ? 'build' : 'worker';
      scope.postMessage({ id: request.id, ok: false, kind, error: toMessage(error) });
    });
};

export {};
