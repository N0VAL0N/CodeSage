import type { VirtualFileSystem } from './vfs';
import type { CommandResult } from './types';
import { normalizeVfsPath, parentVfsPath } from './vfs-path';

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

export function runShellCommand(vfs: VirtualFileSystem, command: string): CommandResult {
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
      return ok(content);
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

    default:
      return fail(`Команда "${name}" не поддерживается. Доступно: ${SHELL_COMMANDS.join(', ')}`);
  }
}
