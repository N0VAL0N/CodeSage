import { describe, expect, it } from 'vitest';

import { executeIdeTool, looksLikePatch } from '../executor';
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
  };

  return { engine: engine as unknown as CodeSageEngine, store };
}

describe('create_file', () => {
  it('создаёт файл, которого нет в песочнице', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });

    const result = await executeIdeTool('create_file', { path: 'src/useCount.ts', content: 'export {}' }, engine);

    expect(result).toContain('создан');
    expect(store['src/useCount.ts']).toBe('export {}');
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

    const result = await executeIdeTool(
      'create_file',
      { path: 'src/App.tsx', content: 'новый код', overwrite: true },
      engine,
    );

    expect(result).toContain('перезаписан');
    expect(store['src/App.tsx']).toBe('новый код');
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

describe('read_file', () => {
  it('без аргумента пути отвечает ошибкой, а не падением', async () => {
    const { engine } = createEngine({});

    await expect(executeIdeTool('read_file', {}, engine)).resolves.toBe('Ошибка: не указан path.');
  });

  it('называет путь, которого нет, вместо пустого ответа', async () => {
    const { engine } = createEngine({});

    await expect(executeIdeTool('read_file', { path: 'src/Ghost.ts' }, engine)).resolves.toBe(
      'Файл src/Ghost.ts не найден.',
    );
  });
});
