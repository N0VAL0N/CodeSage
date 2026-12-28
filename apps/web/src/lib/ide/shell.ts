import type { VirtualFileSystem } from './vfs';
import type { CommandResult } from './types';
import { normalizeVfsPath, parentVfsPath } from './vfs-path';
import { FILE_PAGE_CHARS, countTextLines, filePageNote, takeFilePage } from './file-page';

/**
 * Мини-терминал Web-IDE: команды выполняются над виртуальной ФС в памяти,
 * а не над машиной пользователя. Никакого доступа к реальным процессам,
 * поэтому агент может безопасно «запускать» ls/cat/rm.
 */

/**
 * Разбирает строку на аргументы: кавычки (`cat "my file.ts"`), экранирование
 * (`cat my\ file.ts`). Обратный слэш ведёт себя как в POSIX-shell: в одинарных
 * кавычках он буквален, в двойных экранирует только `"` и `\`, без кавычек —
 * любой следующий символ. Незакрытая кавычка команду не роняет: остаток строки
 * становится аргументом, как и раньше.
 */
export function tokenizeCommand(command: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  /** Аргумент уже начался: пустые кавычки `""` — тоже аргумент. */
  let started = false;

  const chars = [...command.trim()];
  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index];

    if (quote === "'") {
      if (char === "'") quote = null;
      else current += char;
      continue;
    }

    if (char === '\\' && index + 1 < chars.length) {
      const next = chars[index + 1];
      // В двойных кавычках `\` экранирует только `"` и `\`: путь `src\main.ts`
      // внутри кавычек остаётся собой, а не превращается в `srcmain.ts`.
      if (quote === '"' && next !== '"' && next !== '\\') {
        current += char;
        continue;
      }
      current += next;
      started = true;
      index += 1;
      continue;
    }

    if (quote === '"') {
      if (char === '"') quote = null;
      else current += char;
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      started = true;
      continue;
    }

    if (/\s/.test(char)) {
      if (started) {
        tokens.push(current);
        current = '';
        started = false;
      }
      continue;
    }

    current += char;
    started = true;
  }

  if (started) tokens.push(current);
  return tokens;
}

/**
 * Пути из аргументов без флагов: `ls -la .github/workflows` → `.github/workflows`.
 * Раньше флаг становился первым «путём», и команда искала каталог `/-la`.
 */
function pathArgs(args: readonly string[]): string[] {
  return args.filter((arg) => arg.length > 0 && !arg.startsWith('-'));
}

function ok(output: string): CommandResult {
  return { exitCode: 0, output };
}

function fail(output: string): CommandResult {
  return { exitCode: 1, output };
}

/**
 * Подсказка к «не найден»: ближайший существующий каталог и его содержимое.
 * Агент сразу видит, что каталога нет вообще (или в нём другое), и не тратит
 * раунды на `ls` наугад.
 */
function missingHint(vfs: VirtualFileSystem, path: string): string {
  let dir = parentVfsPath(path);

  for (;;) {
    if (vfs.exists(dir) && !vfs.isFile(dir)) {
      const entries = vfs.ls(dir).sort();
      const preview = entries.length === 0 ? '(пусто)' : entries.slice(0, 20).join(', ');
      return dir === '/' ? ` В корне: ${preview}` : ` В ${dir}: ${preview}`;
    }
    if (dir === '/') return '';
    dir = parentVfsPath(dir);
  }
}

const NPM_NOTE = 'В Web-IDE нет npm: react/react-dom собираются из esm.sh в момент сборки.';

/** Список поддерживаемых команд — его же видят агент и пользователь. */
export const SHELL_COMMANDS = ['pwd', 'ls', 'cat', 'mkdir', 'touch', 'rm', 'echo', 'npm'] as const;

/**
 * Чего в мини-терминале нет. Один текст на описание инструмента
 * (`run_terminal_command`) и на ошибки: в живом прогоне модель сочинила
 * `cat src/app.js | sed -n '40000,41000p'`, потому что описание обещало
 * «ls, cat, npm install и т.д.» — и она считала, что перед ней настоящий shell.
 */
export const SHELL_CAPABILITIES =
  'Одна команда за вызов: пайпы (|), перенаправления (>, >>, <), цепочки (; && &) и подстановки ($(), обратные кавычки) не поддерживаются. ' +
  `sed, grep, head, tail, find, awk, wc и git тоже отсутствуют: часть файла — read_file с offset и limit (cat отдаёт только первые ${FILE_PAGE_CHARS} символов и подсказывает offset), ` +
  'поиск — search_code, правки — create_file/append_file/delete_file, история — git_status/git_commit/git_log.';

const PIPE_NOTE =
  'Пайпы (|) не поддерживаются: выполняется только одна команда. Файл (или его часть) — read_file с offset и limit; поиск по проекту — search_code.';
const REDIRECT_NOTE =
  'Перенаправления (>, >>, <) не поддерживаются: файл меняют create_file, append_file и delete_file.';
const CHAIN_NOTE =
  'Несколько команд в одной строке (; && &, перевод строки) не поддерживаются: вызывай по одной команде.';
const SUBST_NOTE = 'Подстановки команд ($(), обратные кавычки) не поддерживаются.';

/**
 * Синтаксис настоящего shell, который наш терминал не исполняет. Ищем вне
 * кавычек: `echo "a | b"` — это текст, а не пайп. Раньше `|` и `>` молча
 * становились аргументами: `cat a | sed ...` возвращал файл целиком, и модель
 * думала, что получила запрошенные строки.
 */
function unsupportedShellSyntax(command: string): string | null {
  let quote: '"' | "'" | null = null;
  const chars = [...command];

  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index];

    if (quote === "'") {
      if (char === "'") quote = null;
      continue;
    }
    if (char === '\\') {
      index += 1;
      continue;
    }
    if (quote === '"') {
      if (char === '"') quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }

    if (char === '|') return PIPE_NOTE;
    if (char === '>' || char === '<') return REDIRECT_NOTE;
    if (char === ';' || char === '&' || char === '\n' || char === '\r') return CHAIN_NOTE;
    if (char === '`') return SUBST_NOTE;
    if (char === '$' && chars[index + 1] === '(') return SUBST_NOTE;
  }

  return null;
}

/**
 * Чем заменить команды, которых здесь нет. Без подсказки модель повторяет
 * попытку другими словами, с подсказкой — сразу идёт в нужный инструмент.
 */
const COMMAND_HINTS: Record<string, string> = {
  sed: 'часть файла — read_file с offset и limit (offset указан в подписи к cat)',
  head: 'начало файла — read_file с limit (cat отдаёт первые символы)',
  tail: 'часть файла — read_file с offset и limit',
  awk: 'часть файла — read_file с offset и limit',
  cut: 'часть файла — read_file с offset и limit',
  sort: 'часть файла — read_file с offset и limit',
  uniq: 'часть файла — read_file с offset и limit',
  tac: 'часть файла — read_file с offset и limit',
  wc: 'размер файла написан в конце вывода cat и в read_file',
  grep: 'поиск по проекту — search_code',
  rg: 'поиск по проекту — search_code',
  find: 'поиск по проекту — search_code',
  git: 'история и коммиты — git_status, git_commit, git_log',
  node: 'код запускается предпросмотром: start_preview и browser_snapshot',
  npx: 'пакетов нет: react/react-dom собираются из esm.sh при сборке',
  curl: 'сети из терминала нет',
  wget: 'сети из терминала нет',
  cp: 'копия файла: read_file → create_file',
  mv: 'переименования агенту нет: create_file с новым путём и delete_file со старым',
  chmod: 'прав у файлов нет',
  sudo: 'прав root нет: терминал работает поверх виртуальной ФС',
  tar: 'архивов нет: выгрузка проекта — кнопка ZIP в воркспейсе',
  unzip: 'архивов нет: проект уже распакован',
  python: 'интерпретаторов нет: Python-проект запускается предпросмотром',
  bash: 'оболочки нет: это мини-терминал поверх виртуальной ФС',
  sh: 'оболочки нет: это мини-терминал поверх виртуальной ФС',
};

/**
 * Хвост к `cat`: размер файла. Модель просила у sed «строки 40000–41000 p»,
 * не зная, что в файле три сотни строк; с размером в выводе такой вопрос
 * снимается сразу.
 */
function fileSizeNote(path: string, content: string): string {
  return `\n\n[${path}: строк ${countTextLines(content)}, символов ${content.length} — файл отдан целиком]`;
}

/**
 * Файл, который показывает `cat`, или null для любой другой команды.
 *
 * Раннеру это нужно, чтобы отличить повторное чтение от работы: повторный
 * `cat` того же файла возвращает ровно тот же — уже обрезанный — текст, и
 * модель должна получить не «повтори последовательность», а «читай дальше
 * через read_file с offset».
 */
export function catTarget(command: string): string | null {
  const [name, ...args] = tokenizeCommand(command);
  if (name !== 'cat') return null;
  const target = pathArgs(args)[0];
  if (!target) return null;
  const path = normalizeVfsPath(target);
  return path === '/' ? null : path;
}

export function runShellCommand(vfs: VirtualFileSystem, command: string): CommandResult {
  const syntax = unsupportedShellSyntax(command);
  if (syntax) return fail(syntax);

  const [name, ...args] = tokenizeCommand(command);

  if (!name) return fail('Пустая команда');

  const targets = pathArgs(args);

  switch (name) {
    case 'pwd':
      return ok('/');

    case 'ls': {
      const dirs = targets.length > 0 ? targets : ['/'];

      // Один путь — прежний формат (просто список имён), несколько — секциями.
      if (dirs.length === 1) {
        const dir = normalizeVfsPath(dirs[0]);
        // vfs.ls() на отсутствующем пути возвращает пустой массив, поэтому
        // проверка существования обязательна: иначе `ls typo` выглядел бы как
        // пустой каталог, и агент шёл бы по ложному следу.
        if (!vfs.exists(dir)) return fail(`ls: ${dir} не найден.${missingHint(vfs, dir)}`);
        if (vfs.isFile(dir)) return fail(`ls: ${dir} — это файл, а не каталог`);
        const entries = vfs.ls(dir);
        if (entries.length === 0) return ok('(пусто)');
        return ok(entries.sort().join('\n'));
      }

      const blocks: string[] = [];
      let failed = false;
      for (const raw of dirs) {
        const dir = normalizeVfsPath(raw);
        if (!vfs.exists(dir)) {
          blocks.push(`${dir}: не найден.${missingHint(vfs, dir)}`);
          failed = true;
          continue;
        }
        if (vfs.isFile(dir)) {
          blocks.push(`${dir}: это файл, а не каталог`);
          failed = true;
          continue;
        }
        const entries = vfs.ls(dir);
        blocks.push(`${dir}:\n${entries.length === 0 ? '(пусто)' : entries.sort().join('\n')}`);
      }
      const output = blocks.join('\n');
      return failed ? fail(output) : ok(output);
    }

    case 'cat': {
      const target = targets[0];
      if (!target) return fail('cat: укажите файл');
      const path = normalizeVfsPath(target);
      if (!vfs.exists(path)) return fail(`cat: файл ${path} не найден.${missingHint(vfs, path)}`);
      const content = vfs.readFile(path);
      if (content === null) {
        return fail(`cat: ${path} — это каталог, а не файл`);
      }
      if (content.length === 0) return ok(`(${path} пуст: строк 0, символов 0)`);

      // Большой файл отдаём страницей: иначе вывод молча срежет ContextPolicy
      // истории, и модель решит, что видела файл целиком.
      const page = takeFilePage(content);
      if (page.next === null) return ok(`${page.text}${fileSizeNote(path, content)}`);

      return ok(
        `${page.text}${filePageNote(path, page)}\n` +
          `… вывод cat обрезан: показано ${page.shown} из ${page.total} символов. Не повторяй cat — ` +
          `продолжение читай через read_file с offset: ${page.next} и limit: ${FILE_PAGE_CHARS}, ` +
          `а нужную строку ищи через search_code.`,
      );
    }

    case 'mkdir': {
      const target = targets[0];
      if (!target) return fail('mkdir: укажите каталог');
      const path = normalizeVfsPath(target);
      if (path === '/') return ok('Каталог / уже существует');
      if (vfs.isFile(path)) return fail(`mkdir: ${path} уже существует как файл`);
      if (vfs.exists(path)) return ok(`Каталог ${path} уже существует`);

      try {
        vfs.vol.mkdirSync(path, { recursive: true });
      } catch (error: unknown) {
        const reason = error instanceof Error ? error.message : String(error);
        return fail(`mkdir: не удалось создать ${path}: ${reason}`);
      }
      return ok(`Каталог ${path} создан`);
    }

    case 'touch': {
      const target = targets[0];
      if (!target) return fail('touch: укажите файл');
      const path = normalizeVfsPath(target);
      // Существующий каталог — не файл: раньше команда бодро отвечала
      // «файл готов», и агент продолжал работу с несуществующим файлом.
      if (vfs.exists(path) && !vfs.isFile(path)) {
        return fail(`touch: ${path} — это каталог, файл с таким именем не создать`);
      }

      try {
        if (!vfs.exists(path)) vfs.writeFile(path, '');
      } catch (error: unknown) {
        const reason = error instanceof Error ? error.message : String(error);
        return fail(`touch: не удалось создать ${path}: ${reason}`);
      }
      return ok(`Файл ${path} готов`);
    }

    case 'rm': {
      const target = targets[0];
      if (!target) return fail('rm: укажите путь');
      const path = normalizeVfsPath(target);
      if (path === '/') return fail('rm: корень удалять нельзя');
      if (!vfs.exists(path)) return fail(`rm: ${path} не найден.${missingHint(vfs, path)}`);
      try {
        vfs.vol.rmSync(path, { recursive: true });
      } catch {
        return fail(`rm: не удалось удалить ${path}`);
      }
      return ok(`Удалено: ${path}`);
    }

    case 'echo':
      return ok(args.join(' '));

    case 'npm':
      return ok(NPM_NOTE);

    default: {
      const hint: string | undefined = COMMAND_HINTS[name];
      const available = `Доступно: ${SHELL_COMMANDS.join(', ')}.`;
      return fail(
        hint
          ? `Команда "${name}" не поддерживается (${hint}). ${available}`
          : `Команда "${name}" не поддерживается. ${SHELL_CAPABILITIES} ${available}`,
      );
    }
  }
}
