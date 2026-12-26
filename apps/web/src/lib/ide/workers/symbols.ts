import { parseFileSymbols, type CodeSymbol } from '../index/symbols';
import { parseSymbolsInWorker } from './client';

/**
 * Разбор символов в отдельном потоке с честным fallback.
 *
 * Воркер может быть недоступен (старый браузер, CSP, падение wasm) — тогда
 * индексация продолжает работать в главном потоке, как до введения воркера.
 */
export async function parseFileSymbolsOffThread(
  path: string,
  content: string,
): Promise<CodeSymbol[]> {
  try {
    return await parseSymbolsInWorker({ path, content });
  } catch (error: unknown) {
    console.warn('[Symbols] wasm-воркер недоступен, разбираю в главном потоке:', error);
    return parseFileSymbols(path, content);
  }
}
