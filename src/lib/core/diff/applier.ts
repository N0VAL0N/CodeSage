import type { CodePatch } from '../types';

/** Максимум строк в SEARCH-блоке: больше — модель жжёт токены и патч отклоняется. */
export const SEARCH_MAX_LINES = 20;

/** Сколько строк просим в промпте: минимальный фрагмент вместо простыни. */
export const SEARCH_RECOMMENDED_LINES = 10;

/** Код ошибки для слишком большого SEARCH: его видят интерфейс и тесты. */
export const SEARCH_TOO_LARGE_CODE = 'search_too_large';

export function countSearchLines(search: string): number {
  if (search.length === 0) return 0;
  return search.split(/\r?\n/).length;
}

/**
 * Валидация размера SEARCH-блока. Возвращает текст ошибки с кодом
 * `search_too_large` или null, если блок допустим.
 */
export function validateSearchSize(search: string, filePath?: string): string | null {
  const lines = countSearchLines(search);
  if (lines <= SEARCH_MAX_LINES) return null;

  const target = filePath ? ` в ${filePath}` : '';
  return (
    `${SEARCH_TOO_LARGE_CODE}: SEARCH-блок${target} занимает ${lines} строк ` +
    `(максимум ${SEARCH_MAX_LINES}). Сократи его до 1–${SEARCH_RECOMMENDED_LINES} строк ` +
    'или замени файл целиком через create_file с overwrite: true.'
  );
}

export function applyPatch(source: string, patch: CodePatch): string {
  const sizeError = validateSearchSize(patch.search, patch.filePath);
  if (sizeError) throw new Error(sizeError);

  const target = patch.filePath ? ` в ${patch.filePath}` : '';

  const searchIndex = source.indexOf(patch.search);
  if (searchIndex !== -1) {
    return (
      source.slice(0, searchIndex) +
      patch.replace +
      source.slice(searchIndex + patch.search.length)
    );
  }

  // Модель иногда съезжает по отступам — тогда ищем блок построчно, игнорируя пробелы.
  const loose = findLooseRange(source, patch.search);
  if (loose) {
    return source.slice(0, loose.start) + patch.replace + source.slice(loose.end);
  }

  throw new Error(`❌ Не удалось применить патч${target}: SEARCH-блок не найден в исходном коде.`);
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
