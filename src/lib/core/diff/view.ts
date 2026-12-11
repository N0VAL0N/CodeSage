import type { CodePatch } from '../types';

/**
 * Представление патча для интерфейса: те же строки, что уедут в файл, но
 * разложенные на «удалено / добавлено». Считается на клиенте и не зависит от
 * DOM — поэтому покрывается обычными тестами, а не браузером.
 */

export interface DiffLine {
  kind: 'removed' | 'added';
  text: string;
}

export interface PatchView {
  /** Стабильный ключ React: путь и порядковый номер блока в ответе модели. */
  id: string;
  filePath: string;
  removed: DiffLine[];
  added: DiffLine[];
  stats: { removed: number; added: number };
}

export interface PatchSummary {
  files: string[];
  blocks: number;
  removed: number;
  added: number;
}

/** Строки без хвостового перевода: он есть в блоке, но не является строкой файла. */
export function toDiffLines(source: string, kind: DiffLine['kind']): DiffLine[] {
  const normalized = source.replace(/\r\n/g, '\n');
  if (normalized.length === 0) return [];

  const lines = normalized.split('\n');
  // Хвостовой \n принадлежит разделителю блока SEARCH/REPLACE, а не содержимому.
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();

  return lines.map((text) => ({ kind, text }));
}

/**
 * Патчи без указанного файла применяются к точке входа проекта — ровно так же,
 * как это делает `runAgent`. Один источник правды на движок и интерфейс.
 */
export function toPatchViews(
  patches: readonly CodePatch[],
  fallbackPath: string,
): PatchView[] {
  return patches.map((patch, index) => {
    const filePath = patch.filePath ?? fallbackPath;
    const removed = toDiffLines(patch.search, 'removed');
    const added = toDiffLines(patch.replace, 'added');

    return {
      id: `${filePath}#${index + 1}`,
      filePath,
      removed,
      added,
      stats: { removed: removed.length, added: added.length },
    };
  });
}

export function patchSummary(views: readonly PatchView[]): PatchSummary {
  const files = new Set<string>();
  let removed = 0;
  let added = 0;

  for (const view of views) {
    files.add(view.filePath);
    removed += view.stats.removed;
    added += view.stats.added;
  }

  return { files: [...files], blocks: views.length, removed, added };
}
