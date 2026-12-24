import type { CodePatch } from '../types';

/**
 * Сколько строк просим в промпте: минимальный фрагмент вместо простыни.
 *
 * Жёсткого лимита нет — как у Cline: блок принимается, если он находится в
 * файле (точно или с поправкой на отступы). Размер — рекомендация для модели,
 * а не причина отклонять корректный большой патч.
 */
export const SEARCH_RECOMMENDED_LINES = 10;

export function countSearchLines(search: string): number {
  if (search.length === 0) return 0;
  return search.split(/\r?\n/).length;
}

/**
 * Применяет SEARCH/REPLACE-патч.
 *
 * Порядок поиска как у Cline: сначала точное совпадение (включая отступы и
 * переводы строк), затем построчное сравнение без пробелов по краям. Это
 * позволяет модели ошибаться в отступах, но не угадывать смысл: если блока
 * нет, патч честно падает с ошибкой и не портит файл.
 */
export function applyPatch(source: string, patch: CodePatch): string {
  const target = patch.filePath ? ` в ${patch.filePath}` : '';
  const range = findPatchRange(source, patch.search);

  if (!range) {
    throw new Error(`❌ Не удалось применить патч${target}: SEARCH-блок не найден в исходном коде.`);
  }

  return source.slice(0, range.start) + patch.replace + source.slice(range.end);
}

export interface PatchRange {
  start: number;
  end: number;
}

/** Границы найденного SEARCH-блока; экспортируется для тестов и предпросмотра диффа. */
export function findPatchRange(source: string, search: string): PatchRange | null {
  // Пустой SEARCH — создание нового файла; applyPatch с ним не вызывается,
  // но для полноты считаем границы пустыми в начале файла.
  if (search.length === 0) return { start: 0, end: 0 };

  const exact = source.indexOf(search);
  if (exact !== -1) {
    return { start: exact, end: exact + search.length };
  }

  return findLooseRange(source, search);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Ищет SEARCH-блок, нечувствительный к отступам: пробелы по краям строк игнорируются.
 * Возвращает границы без ведущего отступа — его сохраняем как есть в исходнике.
 */
function findLooseRange(source: string, search: string): { start: number; end: number } | null {
  const lines = search.split('\n').map((line) => line.trim());
  if (lines.every((line) => line.length === 0)) return null;

  const pattern = lines.map(escapeRegExp).join('[ \\t]*\\r?\\n[ \\t]*');
  const match = new RegExp(`^[ \\t]*${pattern}[ \\t]*$`, 'm').exec(source);
  if (!match) return null;

  const indent = /^[ \t]*/.exec(match[0])?.[0] ?? '';

  return { start: match.index + indent.length, end: match.index + match[0].length };
}
