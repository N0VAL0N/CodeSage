/**
 * Сжатие DOM в текст для модели.
 *
 * Скрипт в iframe отдаёт плоский список узлов — он не решает, что важно, и не
 * умеет считать бюджет. Всё «умное» здесь: отступы по глубине, номера ссылок
 * `[N]` для интерактивных узлов, порядок атрибутов, обрезка до
 * `SNAPSHOT_MAX_CHARS`. Функция чистая, поэтому проверяется тестами без DOM.
 */

import { SNAPSHOT_MAX_CHARS, type RawDomNode, type SnapshotPayload } from './protocol';

/** Порядок атрибутов фиксирован: одинаковый DOM даёт одинаковый текст (и тот же кэш). */
const ATTR_ORDER = ['id', 'type', 'name', 'placeholder', 'label', 'role', 'href', 'value'] as const;

export interface SnapshotSummary {
  text: string;
  /** Сколько узлов попало в текст. */
  shown: number;
  /** Сколько узлов насчитал скрипт. */
  total: number;
  truncated: boolean;
}

function formatAttrs(attrs: Record<string, string> | undefined): string {
  if (!attrs) return '';

  const parts: string[] = [];
  for (const key of ATTR_ORDER) {
    const value = attrs[key];
    if (!value || value === 'false') continue;
    parts.push(key === 'id' ? `#${value}` : `${key}="${value}"`);
  }

  // `disabled` приходит строкой 'true': показываем его отдельным флагом, а не парой ключ-значение.
  if (attrs.disabled === 'true') parts.push('[disabled]');

  return parts.length > 0 ? ` ${parts.join(' ')}` : '';
}

function formatNode(node: RawDomNode): string {
  const indent = ' '.repeat(Math.min(Math.max(node.depth, 0), 10) * 2);
  const mark = node.interactive ? '▸ ' : '';
  const ref = node.ref > 0 ? `[${node.ref}] ` : '';
  const text = node.text ? ` «${node.text}»` : '';

  return `${indent}${mark}${ref}${node.tag}${formatAttrs(node.attrs)}${text}`;
}

export function summarizeSnapshot(
  payload: SnapshotPayload,
  maxChars: number = SNAPSHOT_MAX_CHARS,
): SnapshotSummary {
  const nodes = Array.isArray(payload.nodes) ? payload.nodes : [];
  const lines: string[] = [];
  let used = 0;

  // Первая строка — фактический viewport: по ней модель понимает, мобильный это
  // снимок или десктопный, и не путает адаптивность с ошибкой вёрстки.
  const viewport = payload.viewport;
  if (viewport && Number.isFinite(viewport.width) && Number.isFinite(viewport.height)) {
    const line = `viewport: ${Math.round(viewport.width)}×${Math.round(viewport.height)}`;
    if (line.length + 1 <= maxChars) {
      lines.push(line);
      used += line.length + 1;
    }
  }

  for (const node of nodes) {
    const line = formatNode(node);
    // +1 — перевод строки: бюджет считаем по итоговому тексту, а не по узлам.
    if (used + line.length + 1 > maxChars) break;
    lines.push(line);
    used += line.length + 1;
  }

  const total = Number.isFinite(payload.total) ? payload.total : nodes.length;
  const truncated = Boolean(payload.truncated) || lines.length < nodes.length;

  if (truncated) {
    lines.push(`… обрезано: показано ${lines.length} из ${total} узлов`);
  }

  return { text: lines.join('\n'), shown: lines.length, total, truncated };
}
