import { afterEach, describe, expect, it, vi } from 'vitest';

import { executeIdeTool, looksLikePatch } from '../executor';
import { MAX_FILE_CHUNK_CHARS } from '@/lib/core/agent/tool-args';
import type { CodeSageEngine } from '../../engine';

interface FakeEngine {
  engine: CodeSageEngine;
  store: Record<string, string>;
}

function createEngine(files: Record<string, string>): FakeEngine {
  const store = { ...files };
  // Как и настоящий движок: ведущий слеш в пути не делает файл другим.
  const clean = (path: string) => (path.startsWith('/') ? path.slice(1) : path);

  const engine = {
    readFile: async (path: string) => store[clean(path)] ?? null,
    readFileSync: (path: string) => store[clean(path)] ?? null,
    writeFile: async (path: string, content: string) => {
      store[clean(path)] = content;
      return { exitCode: 0, output: `Файл ${path} создан.` };
    },
    deleteFile: async (path: string) => {
      const key = clean(path);
      if (!(key in store)) return { exitCode: 1, output: `Не удалось удалить ${path}.` };
      delete store[key];
      return { exitCode: 0, output: `Файл ${key} удалён.` };
    },
  };

  return { engine: engine as unknown as CodeSageEngine, store };
}

describe('create_file', () => {
  it('без path не исполняется и объясняет модели, что повторить', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });

    const result = await executeIdeTool('create_file', { content: 'export const x = 1;' }, engine);

    expect(result).toContain('Ты вызвал create_file без path. Укажи path первым аргументом');
    expect(store).toEqual({ 'src/App.tsx': 'код' });
  });

  it('отклоняет placeholder и слишком короткую заглушку', async () => {
    const { engine, store } = createEngine({});

    const placeholder = await executeIdeTool(
      'create_file',
      { path: 'src/Home.tsx', content: 'placeholder' },
      engine,
    );
    const tiny = await executeIdeTool('create_file', { path: 'src/Tiny.tsx', content: 'x' }, engine);
    const overwritten = await executeIdeTool(
      'create_file',
      { path: 'src/App.tsx', content: 'placeholder', overwrite: true },
      engine,
    );

    expect(placeholder).toContain('заглушку');
    expect(tiny).toContain('заглушку');
    expect(overwritten).toContain('заглушку');
    expect(store).toEqual({});
  });

  it('создаёт файл, которого нет в песочнице', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });

    const content = 'export const value = 1;';
    const result = await executeIdeTool('create_file', { path: 'src/useCount.ts', content }, engine);

    expect(result).toContain('создан');
    expect(store['src/useCount.ts']).toBe(content);
  });

  it('не принимает слишком большой файл одним вызовом', async () => {
    const { engine, store } = createEngine({});

    const result = await executeIdeTool(
      'create_file',
      { path: 'src/Big.tsx', content: 'a'.repeat(MAX_FILE_CHUNK_CHARS + 1) },
      engine,
    );

    expect(result).toContain('Файл слишком большой для одного вызова');
    expect(result).toContain('append_file');
    expect(store).toEqual({});
  });

  it('не перезаписывает существующий файл и просит патч', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'важный код' });

    const result = await executeIdeTool('create_file', { path: 'src/App.tsx', content: 'пустышка' }, engine);

    // Молчаливая перезапись — потеря кода: инструмент обязан отказать.
    expect(result).toContain('уже есть');
    expect(result).toContain('SEARCH/REPLACE');
    expect(store['src/App.tsx']).toBe('важный код');
  });

  it('путь со ведущим слешем сравнивается с тем же файлом', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'важный код' });

    const result = await executeIdeTool('create_file', { path: '/src/App.tsx', content: 'пустышка' }, engine);

    // Движок сам нормализует слеш при чтении, поэтому защита срабатывает и здесь.
    expect(result).toContain('уже есть');
    expect(store['src/App.tsx']).toBe('важный код');
  });

  it('перезаписывает существующий файл только с overwrite: true', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'важный код' });

    const content = 'новый рабочий код';
    const result = await executeIdeTool(
      'create_file',
      { path: 'src/App.tsx', content, overwrite: true },
      engine,
    );

    expect(result).toContain('перезаписан');
    expect(store['src/App.tsx']).toBe(content);
  });

  it('перезаписывает существующий файл больше 10 000 символов при overwrite: true', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'важный код' });
    const content = `export const value = 1;\n${'// строка\n'.repeat(2_000)}`;

    expect(content.length).toBeGreaterThan(MAX_FILE_CHUNK_CHARS);

    const result = await executeIdeTool(
      'create_file',
      { path: 'src/App.tsx', content, overwrite: true },
      engine,
    );

    expect(result).toContain('перезаписан');
    expect(store['src/App.tsx']).toBe(content);
  });

  it('отклоняет SEARCH/REPLACE-патч в overwrite: true и не портит файл', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'важный код' });
    const patch = [
      '<<<<<<< SEARCH',
      'важный код',
      '=======',
      'новый код',
      '>>>>>>> REPLACE',
    ].join('\n');

    const result = await executeIdeTool(
      'create_file',
      { path: 'src/App.tsx', content: patch, overwrite: true },
      engine,
    );

    expect(result).toContain('это патч, а не файл');
    expect(result).toContain('patch-инструмент');
    expect(store['src/App.tsx']).toBe('важный код');
  });

  it('не считает патчем обычный код с разделителем из равно', () => {
    expect(looksLikePatch('const a = 1;\n// =======\nexport { a };')).toBe(false);
    expect(looksLikePatch('<<<<<<< SEARCH\nold\n=======\nnew\n>>>>>>> REPLACE')).toBe(true);
  });

  it('ловит неполный патч: одного маркера SEARCH или REPLACE уже достаточно', () => {
    expect(looksLikePatch('<<<<<<< SEARCH\nold code')).toBe(true);
    expect(looksLikePatch('new code\n>>>>>>> REPLACE')).toBe(true);
    expect(looksLikePatch('const a = 1;\n=======\nconst b = 2;')).toBe(false);
  });

  it('отклоняет патч в markdown-обёртке и с путём перед блоком при overwrite: true', async () => {
    const { engine, store } = createEngine({ 'src/Layout.tsx': 'старый Layout' });
    const patch = [
      'src/Layout.tsx',
      '```tsx',
      '<<<<<<< SEARCH',
      'старый Layout',
      '=======',
      'новый Layout',
      '>>>>>>> REPLACE',
      '```',
    ].join('\n');

    const result = await executeIdeTool(
      'create_file',
      { path: 'src/Layout.tsx', content: patch, overwrite: true },
      engine,
    );

    expect(result).toContain('это патч, а не файл');
    expect(store['src/Layout.tsx']).toBe('старый Layout');
  });

  it('в режиме задания не перезаписывает файл вне списка задания', async () => {
    const { engine, store } = createEngine({
      'src/App.tsx': 'код задания',
      'src/Other.tsx': 'чужой код',
    });
    const scope = { allowCreateFiles: true, allowedPaths: ['src/App.tsx'] };

    const result = await executeIdeTool(
      'create_file',
      { path: 'src/Other.tsx', content: 'пустышка', overwrite: true },
      engine,
      scope,
    );

    expect(result).toContain('не входит в задание');
    expect(store['src/Other.tsx']).toBe('чужой код');
  });
});

describe('append_file', () => {
  it('дописывает часть в существующий файл ровно как передано', async () => {
    const { engine, store } = createEngine({ 'src/Big.tsx': 'export const part1 = 1;\n' });

    const result = await executeIdeTool(
      'append_file',
      { path: 'src/Big.tsx', content: 'export const part2 = 2;\n' },
      engine,
    );

    expect(result).toContain('дописано');
    expect(store['src/Big.tsx']).toBe('export const part1 = 1;\nexport const part2 = 2;\n');
  });

  it('без существующего файла просит сначала create_file', async () => {
    const { engine } = createEngine({});

    const result = await executeIdeTool(
      'append_file',
      { path: 'src/Ghost.tsx', content: 'export const x = 1;' },
      engine,
    );

    expect(result).toContain('не найден');
    expect(result).toContain('create_file');
  });

  it('в режиме задания не дописывает файл вне списка задания', async () => {
    const { engine, store } = createEngine({
      'src/App.tsx': 'код задания',
      'src/Other.tsx': 'чужой код',
    });
    const scope = { allowCreateFiles: true, allowedPaths: ['src/App.tsx'] };

    const result = await executeIdeTool(
      'append_file',
      { path: 'src/Other.tsx', content: '\n// дописка' },
      engine,
      scope,
    );

    expect(result).toContain('не входит в задание');
    expect(store['src/Other.tsx']).toBe('чужой код');
  });

  it('не дописывает патч и слишком большой кусок', async () => {
    const { engine, store } = createEngine({ 'src/Big.tsx': 'export const x = 1;\n' });

    const patch = await executeIdeTool(
      'append_file',
      { path: 'src/Big.tsx', content: '<<<<<<< SEARCH\nold\n=======\nnew\n>>>>>>> REPLACE' },
      engine,
    );
    const oversized = await executeIdeTool(
      'append_file',
      { path: 'src/Big.tsx', content: 'a'.repeat(MAX_FILE_CHUNK_CHARS + 1) },
      engine,
    );

    expect(patch).toContain('это патч, а не часть файла');
    expect(oversized).toContain('Файл слишком большой для одного вызова');
    expect(store['src/Big.tsx']).toBe('export const x = 1;\n');
  });
});

describe('delete_file', () => {
  it('удаляет файл и говорит, что его можно вернуть откатом', async () => {
    const { engine, store } = createEngine({
      'src/App.tsx': 'код',
      'src/OldCounter.tsx': 'старый счётчик',
    });

    const result = await executeIdeTool('delete_file', { path: 'src/OldCounter.tsx' }, engine);

    expect(result).toContain('удалён');
    expect(result).toContain('откатом чекпоинта');
    expect(store['src/OldCounter.tsx']).toBeUndefined();
  });

  it('без path и для несуществующего файла отвечает ошибкой', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });

    await expect(executeIdeTool('delete_file', {}, engine)).resolves.toBe(
      'Ошибка: Ты вызвал delete_file без path. Укажи path первым аргументом и повтори вызов.',
    );
    await expect(executeIdeTool('delete_file', { path: 'src/Ghost.tsx' }, engine)).resolves.toContain(
      'не найден',
    );
  });

  it('не удаляет служебные файлы .git и файлы в режиме задания', async () => {
    const { engine, store } = createEngine({
      'src/App.tsx': 'код',
      '.git/config': '[core]',
    });
    const scope = { allowCreateFiles: true, allowedPaths: ['src/App.tsx'] };

    await expect(executeIdeTool('delete_file', { path: '.git/config' }, engine)).resolves.toContain(
      '.git удалять нельзя',
    );
    await expect(
      executeIdeTool('delete_file', { path: 'src/App.tsx' }, engine, scope),
    ).resolves.toContain('недоступно в режиме задания');
    expect(store['.git/config']).toBe('[core]');
    expect(store['src/App.tsx']).toBe('код');
  });
});

describe('read_file', () => {
  it('без аргумента пути отвечает ошибкой, а не падением', async () => {
    const { engine } = createEngine({});

    await expect(executeIdeTool('read_file', {}, engine)).resolves.toBe(
      'Ошибка: Ты вызвал read_file без path. Укажи path первым аргументом и повтори вызов.',
    );
  });

  it('называет путь, которого нет, вместо пустого ответа', async () => {
    const { engine } = createEngine({});

    await expect(executeIdeTool('read_file', { path: 'src/Ghost.ts' }, engine)).resolves.toBe(
      'Файл src/Ghost.ts не найден.',
    );
  });
});

describe('github_create_repo', () => {
  /** Окно с localStorage и событиями: панель «Изменения» ловит привязку живьём. */
  function stubWindow(): Map<string, string> {
    const store = new Map<string, string>();
    const target = new EventTarget();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
      },
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
    });
    return store;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('привязывает проект к созданному репозиторию и не просит перечитывать файлы', async () => {
    const store = stubWindow();
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(String(url));
        if (String(url).includes('/api/github/repos')) {
          return new Response(
            JSON.stringify({
              fullName: 'octocat/my-bot',
              url: 'https://github.com/octocat/my-bot',
              defaultBranch: 'main',
              private: true,
            }),
            { status: 201 },
          );
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    const { engine } = createEngine({});
    const result = await executeIdeTool(
      'github_create_repo',
      { name: 'my-bot' },
      engine,
      undefined,
      's-1',
    );

    expect(result).toContain('octocat/my-bot');
    // Репозиторий создаётся с начальным коммитом (auto_init), а источник истины —
    // песочница: модели незачем идти проверять файлы в GitHub.
    expect(result).toContain('auto_init');
    expect(result).toContain('не нужно');

    expect(store.get('codesage:github-link:s-1')).toBe(
      JSON.stringify({ repo: 'octocat/my-bot', branch: 'main' }),
    );
    expect(calls.some((url) => url.includes('/api/github/links'))).toBe(true);
  });
});
