import type { CodeSageEngine } from '../engine';

/**
 * Поиск по проекту как инструмент агента.
 *
 * Зачем: без поиска модель ищет вслепую через `read_file` (то есть уже зная путь)
 * или через терминал, которого нет в учебных контурах. Инструмент читает ту же
 * VFS, что и остальные, поэтому стоит один раунд и ничего не отправляет в сеть.
 *
 * Ответ уходит в промпт, поэтому он ограничен и по числу файлов, и по символам:
 * «нашёл всё» — это дорогая строка, а модели нужен только адрес и строка.
 */

/** Служебные и слишком большие каталоги: кода пользователя там нет. */
const SKIP_PREFIXES = ['.git/', 'node_modules/', 'public/wasm/', 'public/esbuild/'];

const MAX_FILES = 8;
const MAX_LINES_PER_FILE = 4;
const MAX_RESULT_CHARS = 2_000;
/** Сколько строк вокруг совпадения отдаём максимум: больше — уже чтение файла. */
export const SEARCH_CONTEXT_LINES = 3;

export const searchTools = [
  {
    type: 'function' as const,
    function: {
      name: 'search_code',
      description:
        `Ищет строку или имя символа по файлам проекта и возвращает совпадения с номерами строк. Используй, когда путь неизвестен: это дешевле, чем читать файлы наугад. Контекст — до ${SEARCH_CONTEXT_LINES} строк вокруг совпадения, чтобы не читать файл ради одной строки.`,
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Имя функции, класса или текст для поиска' },
          context: {
            type: 'number',
            description: `Сколько строк до и после совпадения показать (0–${SEARCH_CONTEXT_LINES}, по умолчанию 0)`,
          },
        },
        required: ['query'],
      },
    },
  },
];

/** Источник поиска: список путей и читатель. В тестах подменяется без VFS. */
export interface SearchSource {
  files: string[];
  readFile(path: string): string | null;
}

/**
 * Ищет по имени файла и по содержимому. Чистая функция: тот же вход — тот же
 * текст, что важно и для тестов, и для кэша (ответ инструмента попадает в промпт).
 *
 * `context` показывает строки вокруг совпадения: модель видит объявление целиком
 * и не читает файл ради одной строки.
 */
export function searchCode(query: string, source: SearchSource, context = 0): string {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) {
    return 'Ошибка: запрос слишком короткий — нужно минимум 2 символа.';
  }

  const around = Math.max(0, Math.min(SEARCH_CONTEXT_LINES, Math.floor(context)));
  const blocks: string[] = [];

  for (const path of source.files) {
    if (SKIP_PREFIXES.some((prefix) => path.startsWith(prefix))) continue;

    const nameMatches = path.toLowerCase().includes(needle);
    const content = source.readFile(path);
    const lines =
      content === null
        ? []
        : around > 0
          ? matchLinesWithContext(content, needle, around)
          : matchLines(content, needle);

    if (lines.length === 0 && !nameMatches) continue;

    const header = nameMatches ? `${path} (совпадение в имени)` : path;
    const body =
      lines.length > 0
        ? lines.map((line) => `${line.hit ? '»' : ' '} L${line.number}: ${line.text}`).join('\n')
        : '  (совпадений в коде нет)';

    blocks.push(`${header}\n${body}`);
    if (blocks.length >= MAX_FILES) break;
  }

  if (blocks.length === 0) return `Ничего не найдено по запросу «${query.trim()}».`;

  const text = blocks.join('\n\n');
  return text.length > MAX_RESULT_CHARS
    ? `${text.slice(0, MAX_RESULT_CHARS)}\n… (ответ обрезан: уточни запрос)`
    : text;
}

interface SearchLine {
  number: number;
  text: string;
  /** Строка совпала с запросом (контекстные помечаются иначе). */
  hit?: boolean;
}

function matchLines(content: string, needle: string): SearchLine[] {
  return content
    .split('\n')
    .map((text, index) => ({ number: index + 1, text: text.trim() }))
    .filter((line) => line.text.toLowerCase().includes(needle))
    .slice(0, MAX_LINES_PER_FILE);
}

/** Совпадения плюс строки контекста вокруг них: соседние окна склеиваются. */
function matchLinesWithContext(content: string, needle: string, around: number): SearchLine[] {
  const source = content.split('\n');
  const hits = new Set<number>();

  source.forEach((text, index) => {
    if (hits.size >= MAX_LINES_PER_FILE) return;
    if (text.toLowerCase().includes(needle)) hits.add(index + 1);
  });

  if (hits.size === 0) return [];

  const wanted = new Set<number>();
  for (const hit of hits) {
    for (let line = hit - around; line <= hit + around; line += 1) {
      if (line >= 1 && line <= source.length) wanted.add(line);
    }
  }

  return [...wanted]
    .sort((left, right) => left - right)
    .map((line) => ({
      number: line,
      text: (source[line - 1] ?? '').trim(),
      hit: hits.has(line),
    }));
}

/** Точка входа для `executeIdeTool`: аргументы приходят от модели, доверять им нельзя. */
export async function executeSearchTool(
  args: { query?: unknown; context?: unknown },
  engine: CodeSageEngine,
): Promise<string> {
  const query = typeof args.query === 'string' ? args.query : '';
  const raw = args.context;
  const parsed = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : 0;
  const context = Number.isFinite(parsed) ? Math.floor(parsed) : 0;
  return searchCode(
    query,
    {
      files: engine.getAllFiles(),
      readFile: (path) => engine.readFileSync(path),
    },
    context,
  );
}
