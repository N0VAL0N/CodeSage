/**
 * Постраничный показ файла: один и тот же срез для `read_file` и `cat`.
 *
 * Раньше и `read_file`, и `cat` отдавали файл целиком, а ContextPolicy молча
 * резал сообщение истории до 8 000 символов: модель получала половину кода без
 * единого намёка, что дальше что-то есть, и шла повторять `cat`/искать `sed`.
 * Теперь страница всегда несёт подпись «показано M из N» и подсказку, с каким
 * offset читать дальше, а размер страницы (`FILE_PAGE_CHARS`) заведомо меньше
 * лимита истории — подпись не срезается.
 *
 * Модуль чистый: без VFS, DOM и React.
 */

/** Сколько символов файла отдаём за один вызов `read_file` и за `cat`. */
export const FILE_PAGE_CHARS = 6_000;

export interface FilePage {
  /** Символ, с которого начата страница. */
  offset: number;
  /** Текст страницы (без подписи). */
  text: string;
  /** Сколько символов реально показано. */
  shown: number;
  /** Всего символов в файле. */
  total: number;
  /** Offset продолжения или null, если дальше ничего нет. */
  next: number | null;
  /** Первая строка (1-based) на странице. */
  firstLine: number;
  /** Последняя строка (1-based) на странице. */
  lastLine: number;
  /** Всего строк в файле. */
  totalLines: number;
}

function positiveInt(value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.floor(parsed));
}

/** Число строк текста: завершающий перевод строки не считается новой строкой. */
export function countTextLines(text: string): number {
  if (text.length === 0) return 0;
  const body = text.endsWith('\n') ? text.slice(0, -1) : text;
  return body.length === 0 ? 1 : body.split('\n').length;
}

/** Номер строки (1-based), в которой стоит символ с индексом `index`. */
function lineAt(content: string, index: number): number {
  const limit = Math.min(Math.max(index, 0), content.length);
  let line = 1;
  for (let cursor = 0; cursor < limit; cursor += 1) {
    if (content.charCodeAt(cursor) === 10) line += 1;
  }
  return line;
}

/**
 * Срез файла. `offset` и `limit` нормализуются: отрицательные значения
 * считаются нулём, размер страницы не превышает `FILE_PAGE_CHARS` — иначе
 * сообщение истории снова обрежется молча.
 */
export function takeFilePage(
  content: string,
  offset: unknown = 0,
  limit: unknown = FILE_PAGE_CHARS,
): FilePage {
  const total = content.length;
  const start = Math.min(positiveInt(offset, 0), total);
  const size = Math.max(1, Math.min(positiveInt(limit, FILE_PAGE_CHARS) || FILE_PAGE_CHARS, FILE_PAGE_CHARS));
  const end = Math.min(start + size, total);
  const text = content.slice(start, end);
  const shown = text.length;

  return {
    offset: start,
    text,
    shown,
    total,
    next: end < total ? end : null,
    firstLine: total === 0 ? 0 : lineAt(content, start),
    lastLine: total === 0 ? 0 : lineAt(content, Math.max(start, end - 1)),
    totalLines: countTextLines(content),
  };
}

/** Страница покрывает файл целиком: подпись не нужна. */
export function isWholeFile(page: FilePage): boolean {
  return page.offset === 0 && page.next === null;
}

/**
 * Подпись к странице: размер, номера строк и offset продолжения. Модель должна
 * видеть, что файл не закончился, и знать, с какого символа читать дальше.
 */
export function filePageNote(path: string, page: FilePage): string {
  if (page.total === 0) return `\n\n[${path}: файл пуст — 0 символов]`;

  if (isWholeFile(page)) {
    return `\n\n[${path}: строк ${page.totalLines}, символов ${page.total} — файл показан целиком]`;
  }

  if (page.shown === 0) {
    return `\n\n[${path}: offset ${page.offset} — за концом файла (символов ${page.total}); файл кончился]`;
  }

  const tail =
    page.next === null
      ? 'это конец файла'
      : `остальное — read_file с offset: ${page.next}`;

  return `\n\n[${path}: показано ${page.shown} из ${page.total} символов (строки ${page.firstLine}–${page.lastLine} из ${page.totalLines}); ${tail}]`;
}
