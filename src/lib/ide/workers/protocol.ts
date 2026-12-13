import { isBundlePath } from '@/lib/core/formats';

import type { BuildResult } from '../build-result';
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

export type WasmWorkerValue = string | CodeSymbol[] | BuildResult;

export type WasmWorkerReply =
  | { id: number; ok: true; value: WasmWorkerValue }
  | { id: number; ok: false; kind: 'build' | 'worker'; error: string };

/**
 * Воркеру нужны только форматы с esbuild-loader (js/ts/json/css). Список
 * приходит из реестра форматов, а не дублируется здесь. Остальные файлы
 * esbuild сам не загрузит, поэтому фильтр экономит передачу `.git` и мусора.
 */
export function isBundleSource(path: string): boolean {
  return isBundlePath(path);
}

export function bundleSources(files: readonly WasmSourceFile[]): WasmSourceFile[] {
  return files.filter((file) => isBundleSource(file.path));
}
