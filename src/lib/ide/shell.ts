import type { VirtualFileSystem } from './vfs';
import type { CommandResult } from './types';

/**
 * Мини-терминал Web-IDE: команды выполняются над виртуальной ФС в памяти,
 * а не над машиной пользователя. Никакого доступа к реальным процессам,
 * поэтому агент может безопасно «запускать» ls/cat/rm.
 */

/** Разбирает строку на аргументы с поддержкой кавычек: cat "my file.ts". */
export function tokenizeCommand(command: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (const char of command.trim()) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }

    if (/\s/.test(char)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }

    current += char;
  }

  if (current) tokens.push(current);
  return tokens;
}

function normalize(path: string | undefined): string {
  if (!path || path === '.' || path === './') return '/';
  const clean = path.replace(/^\.?\//, '');
  return clean ? `/${clean}` : '/';
}

function ok(output: string): CommandResult {
  return { exitCode: 0, output };
}

function fail(output: string): CommandResult {
  return { exitCode: 1, output };
}

const NPM_NOTE = 'В Web-IDE нет npm: react/react-dom собираются из esm.sh в момент сборки.';

/** Список поддерживаемых команд — его же видят агент и пользователь. */
export const SHELL_COMMANDS = ['pwd', 'ls', 'cat', 'mkdir', 'touch', 'rm', 'echo', 'npm'] as const;

export function runShellCommand(vfs: VirtualFileSystem, command: string): CommandResult {
  const [name, ...args] = tokenizeCommand(command);

  if (!name) return fail('Пустая команда');

  switch (name) {
    case 'pwd':
      return ok('/');

    case 'ls': {
      const dir = normalize(args[0]);
      // vfs.ls() на отсутствующем пути возвращает пустой массив, поэтому
      // проверка существования обязательна: иначе `ls typo` выглядел бы как
      // пустой каталог и агент шёл бы по ложному следу.
      if (!vfs.exists(dir)) return fail(`ls: ${dir} не найден`);
      if (vfs.isFile(dir)) return fail(`ls: ${dir} — это файл, а не каталог`);
      const entries = vfs.ls(dir);
      if (entries.length === 0) return ok('(пусто)');
      return ok(entries.sort().join('\n'));
    }

    case 'cat': {
      const target = args[0];
      if (!target) return fail('cat: укажите файл');
      const path = normalize(target);
      if (!vfs.exists(path)) return fail(`cat: файл ${path} не найден`);
      const content = vfs.readFile(path);
      if (content === null) {
        return fail(`cat: ${path} — это каталог, а не файл`);
      }
      return ok(content);
    }

    case 'mkdir': {
      const target = args[0];
      if (!target) return fail('mkdir: укажите каталог');
      const path = normalize(target);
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
      const target = args[0];
      if (!target) return fail('touch: укажите файл');
      const path = normalize(target);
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
      const target = args[0];
      if (!target) return fail('rm: укажите путь');
      const path = normalize(target);
      if (!vfs.exists(path)) return fail(`rm: ${path} не найден`);
      if (path === '/') return fail('rm: корень удалять нельзя');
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
