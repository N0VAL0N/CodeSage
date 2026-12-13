import type { CodeSymbol } from '../index/symbols';

/**
 * Контракт между вкладкой и wasm-воркером.
 *
 * Воркеру передаются только исходники (путь + содержимое), а не VFS и не
 * классы с методами: `postMessage` копирует данные, поэтому всё, что нельзя
 * сериализовать, должно остаться в основном потоке.
 */

export interface WasmSourceFile {
  path: string;
  content: string;
}

export type WasmWorkerJob =
  | { kind: 'compile'; files: WasmSourceFile[]; entryPoint: string }
  | { kind: 'practice'; files: WasmSourceFile[]; entryFile: string }
  | { kind: 'symbols'; file: WasmSourceFile };

export interface WasmWorkerRequest {
  id: number;
  job: WasmWorkerJob;
}

export type WasmWorkerReply =
  | { id: number; ok: true; value: string | CodeSymbol[] }
  | { id: number; ok: false; kind: 'build' | 'worker'; error: string };

/**
 * esbuild нужны только js/ts/json: остальные файлы он всё равно не загрузит.
 * Фильтр на стороне клиента экономит передачу `.git` и прочего мусора.
 */
const BUNDLE_EXTENSIONS = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json']);

export function isBundleSource(path: string): boolean {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return BUNDLE_EXTENSIONS.has(ext);
}

export function bundleSources(files: readonly WasmSourceFile[]): WasmSourceFile[] {
  return files.filter((file) => isBundleSource(file.path));
}
