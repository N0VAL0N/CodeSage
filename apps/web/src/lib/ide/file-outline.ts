/**
 * Оглавление файла и чтение по имени символа.
 *
 * Зачем: `read_file` без аргументов отдаёт файл целиком или страницей в
 * 6 000 символов, и модель, которой нужна одна функция из файла на 300 строк,
 * всё равно платит за весь файл — а потом повторяет чтение и упирается в
 * `file_read_ceiling`. Оглавление отвечает «что где лежит» за один дешёвый
 * вызов, а `symbol` отдаёт ровно объявление.
 *
 * Модуль чистый и без tree-sitter: разбор идёт построчно по объявлениям
 * (JS/TS, Python, Rust, Go) — это работает в браузере, в воркере и в тестах,
 * где wasm-грамматик может не быть. Границы блока считаются по скобкам
 * (JS-подобные языки) или по отступу (Python) — эвристика, но честная:
 * ошибка не ломает чтение, модель всегда может взять `start`/`end` сама.
 */

import { countTextLines, takeLineRange, type LineRange } from './file-page';

export interface OutlineEntry {
  /** Номер строки объявления (1-based). */
  line: number;
  /** Вид объявления словом: «функция», «класс», «интерфейс»… */
  kind: string;
  /** Имя символа. */
  name: string;
}

/** Сколько объявлений показываем в оглавлении: дальше модель тонет в списке. */
export const OUTLINE_MAX_ENTRIES = 60;
/** Потолок ответа `outline`: ответ инструмента уходит в промпт. */
export const OUTLINE_MAX_CHARS = 2_000;
/** Строку длиннее этого в оглавление не тащим: это данные, а не объявление. */
const OUTLINE_LINE_CHARS = 200;

interface DeclarationPattern {
  pattern: RegExp;
  kinds: Record<string, string>;
}

const DECLARATIONS: DeclarationPattern[] = [
  {
    // JS/TS: export/default/declare/async + вид объявления + имя.
    pattern:
      /^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(function\*?|class|interface|type|enum|const|let|var)\s+([A-Za-z_$][\w$]*)/,
    kinds: {
      function: 'функция',
      class: 'класс',
      interface: 'интерфейс',
      type: 'тип',
      enum: 'перечисление',
      const: 'константа',
      let: 'переменная',
      var: 'переменная',
    },
  },
  {
    // Python.
    pattern: /^\s*(?:async\s+)?(def|class)\s+([A-Za-z_]\w*)/,
    kinds: { def: 'функция', class: 'класс' },
  },
  {
    // Rust.
    pattern:
      /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(fn|struct|enum|trait|impl|mod)\s+([A-Za-z_]\w*)/,
    kinds: {
      fn: 'функция',
      struct: 'структура',
      enum: 'перечисление',
      trait: 'трейт',
      impl: 'реализация',
      mod: 'модуль',
    },
  },
  {
    // Go: метод с получателем `func (r *Repo) Save(` тоже ловится.
    pattern: /^\s*(func)\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/,
    kinds: { func: 'функция' },
  },
];

/** Объявления файла построчно: имя, вид и номер строки. */
export function outlineFile(content: string): OutlineEntry[] {
  const lines = content.split('\n');
  const entries: OutlineEntry[] = [];

  for (let index = 0; index < lines.length && entries.length < OUTLINE_MAX_ENTRIES; index += 1) {
    const line = lines[index];
    if (line.length > OUTLINE_LINE_CHARS) continue;

    for (const { pattern, kinds } of DECLARATIONS) {
      const match = pattern.exec(line);
      if (!match) continue;

      const keyword = match[1];
      const name = match[2];
      const kind = kinds[keyword] ?? 'объявление';
      entries.push({ line: index + 1, kind, name });
      break;
    }
  }

  return entries;
}

/** Текст оглавления для ответа инструмента. */
export function formatFileOutline(path: string, content: string): string {
  const totalLines = countTextLines(content);
  if (totalLines === 0) return `${path}: файл пуст (0 строк).`;

  const entries = outlineFile(content);
  if (entries.length === 0) {
    return (
      `${path}: оглавление пустое — объявлений не нашлось (строк ${totalLines}). ` +
      'Файл без функций и классов или нестандартный синтаксис: читай фрагмент через read_file с start/end.'
    );
  }

  const header = `${path}: оглавление (строк ${totalLines}, объявлений ${entries.length}):`;
  const rows = entries.map((entry) => `${entry.line}: ${entry.kind} ${entry.name}`);
  const footer = 'Фрагмент: read_file с symbol: «имя» или start/end (номера строк от 1).';
  const text = [header, ...rows, footer].join('\n');

  if (text.length <= OUTLINE_MAX_CHARS) return text;
  return `${text.slice(0, OUTLINE_MAX_CHARS)}\n… (оглавление обрезано: уточни фрагмент через read_file с start/end)`;
}

/** Имя символа без класса: `App.render` ищется и как `render`. */
function lastSegment(name: string): string {
  const parts = name.split('.');
  return parts[parts.length - 1] ?? name;
}

/** Ищем объявление по имени: точное совпадение, затем хвост `Class.method`, затем вхождение. */
export function findOutlineEntry(
  entries: readonly OutlineEntry[],
  name: string,
): OutlineEntry | null {
  const needle = name.trim().toLowerCase();
  if (needle.length === 0) return null;

  const exact = entries.find((entry) => entry.name.toLowerCase() === needle);
  if (exact) return exact;

  const tail = entries.find((entry) => lastSegment(entry.name.toLowerCase()) === needle);
  if (tail) return tail;

  return entries.find((entry) => entry.name.toLowerCase().includes(needle)) ?? null;
}

/** Строки без строковых литералов и комментариев: скобки в них — не блок. */
function stripLiterals(line: string): string {
  return line
    .replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '')
    .replace(/\/\/.*$/, '')
    .replace(/#.*$/, '');
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/** Блок по отступу (Python): строки глубже объявления, пока отступ не вернулся. */
function indentedBlockEnd(lines: readonly string[], startIndex: number): number {
  const base = indentOf(lines[startIndex] ?? '');
  let last = startIndex;

  for (let index = startIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim().length === 0) continue;
    if (indentOf(line) <= base) break;
    last = index;
  }

  return last;
}

/** Последняя строка объявления: по скобкам (JS-подобные) или по отступу (Python). */
export function symbolBlockEnd(lines: readonly string[], startIndex: number): number {
  const first = stripLiterals(lines[startIndex] ?? '');
  if (/:\s*$/.test(first)) return indentedBlockEnd(lines, startIndex);

  let depth = 0;
  let opened = false;

  for (let index = startIndex; index < lines.length; index += 1) {
    const clean = stripLiterals(lines[index]);

    for (const char of clean) {
      if (char === '{') {
        depth += 1;
        opened = true;
      } else if (char === '}') {
        depth -= 1;
      }
    }

    if (opened && depth <= 0) return index;

    if (!opened) {
      // Объявление без блока (тип, константа, сигнатура): одна строка или до `;`.
      if (/[;)]\s*$/.test(clean)) return index;
      if (index - startIndex >= 10) return startIndex;
    }
  }

  return lines.length - 1;
}

/**
 * Фрагмент объявления по имени: границы блока плюс срез по строкам.
 * `null` — символа в оглавлении нет (файл не разобрали или имя другое).
 */
export function readSymbolFragment(
  path: string,
  content: string,
  name: string,
): { entry: OutlineEntry; range: LineRange } | null {
  const entries = outlineFile(content);
  const entry = findOutlineEntry(entries, name);
  if (!entry) return null;

  const lines = content.split('\n');
  const end = symbolBlockEnd(lines, entry.line - 1) + 1;
  return { entry, range: takeLineRange(content, entry.line, end) };
}

/** Символа нет в оглавлении: подсказываем, как найти его иначе. */
export function missingSymbolMessage(path: string, name: string): string {
  return (
    `Символ «${name}» в ${path} не найден в оглавлении. ` +
    'Посмотри объявления целиком — read_file с outline: true; поиск по проекту — find_symbol или search_code.'
  );
}
