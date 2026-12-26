import type { CodePatch } from '../types';
import { parseAIResponse } from './parser';

/**
 * Потоковый разбор Cline-патчей.
 *
 * Модель отдаёт SEARCH/REPLACE-блоки в обычном тексте, поэтому по мере прихода
 * SSE-чанков накапливаем буфер и отдаём каждый блок ровно один раз — как только
 * пришла строка `>>>>>>> REPLACE`. Это позволяет применять правки в редактор
 * сразу, не дожидаясь конца ответа, и не писать один и тот же патч дважды.
 */
export class PatchStreamTracker {
  private buffer = '';
  private emitted = 0;

  /** Добавляет чанк и возвращает новые завершённые патчи. */
  push(chunk: string): CodePatch[] {
    if (!chunk) return [];
    this.buffer += chunk;

    const patches = parseAIResponse(this.buffer).patches;
    if (patches.length <= this.emitted) return [];

    const fresh = patches.slice(this.emitted);
    this.emitted = patches.length;
    return fresh;
  }

  /** Полный накопленный текст раунда. */
  get text(): string {
    return this.buffer;
  }

  reset(): void {
    this.buffer = '';
    this.emitted = 0;
  }
}

/** Ключ патча для сопоставления потокового события с итоговым разбором ответа. */
export function patchKey(patch: CodePatch, fallbackPath: string): string {
  return `${patch.filePath ?? fallbackPath}\u0000${patch.search}\u0000${patch.replace}`;
}
