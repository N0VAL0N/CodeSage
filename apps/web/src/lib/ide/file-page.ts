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

/**
 * Ключ страницы чтения для guard'ов (`readPaths`, дедупликация истории).
 *
 * Модель называет место фрагмента по-разному: смещением символов (`offset`),
 * номерами строк (`start`/`end`), оглавлением (`outline`) или именем символа
 * (`symbol`). Разные фрагменты одного файла должны иметь разные ключи, иначе
 * вторая страница считалась бы повтором первой, а `start: 10` — тем же
 * фрагментом, что `offset: 10`. Пустая строка — чтение файла с начала.
 */
export function readPageKey(args: Record<string, unknown>): string {
  if (args.outline === true) return 'outline';

  const symbol = typeof args.symbol === 'string' ? args.symbol.trim() : '';
  if (symbol.length > 0) return `symbol:${symbol.toLowerCase()}`;

  const offset = positiveInt(args.offset, 0);
  if (offset > 0) return String(offset);

  const start = positiveInt(args.start, 0);
  const end = positiveInt(args.end, 0);
  if (start > 1 || end > 0) return `L${Math.max(1, start)}-${end > 0 ? end : ''}`;

  return '';
}

/** Ключ пути в `readPaths`: страница дописывается к пути через `#`. */
export function readKey(path: string, page = ''): string {
  return page ? `${path}#${page}` : path;
}

export interface LineRange {
  /** Первая показанная строка (1-based). */
  start: number;
  /** Последняя показанная строка (1-based). */
  end: number;
  /** Текст показанных строк (без подписи). */
  text: string;
  /** Сколько символов реально показано. */
  shown: number;
  /** Всего строк в файле. */
  totalLines: number;
  /** Строка продолжения или null, если дальше ничего нет. */
  next: number | null;
  /** Запрошенный `start` оказался за концом файла. */
  pastEnd: boolean;
}

/**
 * Срез файла по номерам строк: так модель думает о файле, когда видит
 * «строки 12–30» в подсказке `search_code` или оглавлении. Размер всё равно
 * ограничен `FILE_PAGE_CHARS` — иначе сообщение истории молча срежется.
 * Строка целиком в лимит не влезает — она отдаётся одна (обрезанной быть не
 * должна: по обрезанной строке нельзя вернуть патч).
 */
export function takeLineRange(content: string, start: unknown, end: unknown): LineRange {
  const totalLines = countTextLines(content);
  const lines = content.split('\n').slice(0, totalLines);
  const first = Math.max(1, positiveInt(start, 1) || 1);
  const requestedEnd = positiveInt(end, 0);
  const last = requestedEnd > 0 ? Math.max(first, Math.min(requestedEnd, totalLines)) : totalLines;

  if (totalLines === 0 || first > totalLines) {
    return {
      start: first,
      end: first,
      text: '',
      shown: 0,
      totalLines,
      next: null,
      pastEnd: true,
    };
  }

  const shownLines: string[] = [];
  let shown = 0;
  let cursor = first;
  for (; cursor <= last; cursor += 1) {
    const line = lines[cursor - 1] ?? '';
    const extra = line.length + (shownLines.length > 0 ? 1 : 0);
    if (shownLines.length > 0 && shown + extra > FILE_PAGE_CHARS) break;
    shownLines.push(line);
    shown += extra;
  }

  const endLine = cursor - 1;
  return {
    start: first,
    end: endLine,
    text: shownLines.join('\n'),
    shown,
    totalLines,
    next: endLine < totalLines ? endLine + 1 : null,
    pastEnd: false,
  };
}

/** Подпись к срезу по строкам: границы, остаток и с чего продолжать. */
export function lineRangeNote(path: string, range: LineRange): string {
  if (range.pastEnd) {
    return `\n\n[${path}: строк всего ${range.totalLines}, start ${range.start} — за концом файла]`;
  }

  const whole = range.start === 1 && range.end === range.totalLines;
  if (whole) {
    return `\n\n[${path}: строк ${range.totalLines}, символов ${range.shown} — файл показан целиком]`;
  }

  const tail =
    range.next === null
      ? 'это конец файла'
      : `продолжение — read_file с start: ${range.next}`;

  return `\n\n[${path}: показаны строки ${range.start}–${range.end} из ${range.totalLines} (символов ${range.shown}); ${tail}]`;
}
