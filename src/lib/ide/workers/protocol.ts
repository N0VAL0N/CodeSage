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
 * Воркеру нужны js/ts/json и css: CSS-импорты компилятор превращает в
 * JS-модули, которые добавляют `<style>` в предпросмотр. Остальные файлы
 * esbuild сам не загрузит, поэтому фильтр экономит передачу `.git` и мусора.
 */
const BUNDLE_EXTENSIONS = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'css']);

export function isBundleSource(path: string): boolean {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return BUNDLE_EXTENSIONS.has(ext);
}

export function bundleSources(files: readonly WasmSourceFile[]): WasmSourceFile[] {
  return files.filter((file) => isBundleSource(file.path));
}
