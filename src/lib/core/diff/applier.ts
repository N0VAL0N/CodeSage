import type { CodePatch } from '../types';

export function applyPatch(source: string, patch: CodePatch): string {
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
