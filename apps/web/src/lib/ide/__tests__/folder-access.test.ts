import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  ensureFolderPermission,
  isFolderAccessSupported,
  isTextFile,
  readFolder,
  writeFolder,
  type DirectoryHandleLike,
  type FileHandleLike,
} from '../folder-access';

interface FakeFile extends FileHandleLike {
  content: string;
}

function fakeFile(name: string, content: string): FakeFile {
  const handle: FakeFile = {
    kind: 'file',
    name,
    content,
    getFile: async () => ({ text: async () => handle.content }),
    createWritable: async () => ({
      write: async (data: string) => {
        handle.content = data;
      },
      close: async () => undefined,
    }),
  };

  return handle;
}

interface FakeTree {
  [name: string]: FakeFile | FakeDirectory;
}

interface FakeDirectory extends DirectoryHandleLike {
  entries: FakeTree;
}

function fakeDir(name: string, entries: FakeTree = {}): FakeDirectory {
  const handle: FakeDirectory = {
    kind: 'directory',
    name,
    entries,
    async *values() {
      for (const entry of Object.values(entries)) yield entry;
    },
    getFileHandle: async (fileName, options) => {
      const existing = entries[fileName];
      if (existing) return existing as FileHandleLike;

      if (!options?.create) throw new Error(`нет файла ${fileName}`);
      const created = fakeFile(fileName, '');
      entries[fileName] = created;
      return created;
    },
    getDirectoryHandle: async (dirName, options) => {
      const existing = entries[dirName];
      if (existing) return existing as DirectoryHandleLike;

      if (!options?.create) throw new Error(`нет каталога ${dirName}`);
      const created = fakeDir(dirName);
      entries[dirName] = created;
      return created;
    },
  };

  return handle;
}

describe('isTextFile', () => {
  it('пускает исходники, стили и конфиги, режет картинки', () => {
    expect(isTextFile('src/App.tsx')).toBe(true);
    expect(isTextFile('src/styles.css')).toBe(true);
    expect(isTextFile('index.html')).toBe(true);
    expect(isTextFile('package.json')).toBe(true);
    expect(isTextFile('.gitignore')).toBe(true);
    expect(isTextFile('public/logo.png')).toBe(false);
  });
});

describe('isFolderAccessSupported', () => {
  it('без window (SSR и node) отвечает false', () => {
    expect(isFolderAccessSupported()).toBe(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('смотрит на наличие showDirectoryPicker, а не на имя браузера', () => {
    // Яндекс Браузер — Chromium: проверка по возможностям пускает его, по UA — нет.
    vi.stubGlobal('window', { showDirectoryPicker: () => Promise.resolve() });
    expect(isFolderAccessSupported()).toBe(true);
  });

  it('в браузере без picker (Firefox, Safari) отвечает false', () => {
    vi.stubGlobal('window', {});
    expect(isFolderAccessSupported()).toBe(false);
  });
});

describe('readFolder', () => {
  it('читает вложенные файлы и пропускает служебные каталоги', async () => {
    const root = fakeDir('project', {
      'package.json': fakeFile('package.json', '{"name":"demo"}'),
      src: fakeDir('src', { 'App.tsx': fakeFile('App.tsx', 'export default 1;') }),
      node_modules: fakeDir('node_modules', { 'x.js': fakeFile('x.js', 'nope') }),
      'logo.png': fakeFile('logo.png', 'binary'),
    });

    const { files, skipped } = await readFolder(root);

    expect(files).toEqual({
      'package.json': '{"name":"demo"}',
      'src/App.tsx': 'export default 1;',
    });
    expect(skipped).toEqual([]);
  });

  it('пропускает тулчейны и сгенерированные ассеты, но берёт тесты', async () => {
    const root = fakeDir('project', {
      src: fakeDir('src', {
        'App.tsx': fakeFile('App.tsx', 'export default 1;'),
        __tests__: fakeDir('__tests__', { 'App.test.tsx': fakeFile('App.test.tsx', 'export {};') }),
      }),
      '.turbo': fakeDir('.turbo', { 'cache.json': fakeFile('cache.json', '{}') }),
      '.runtime': fakeDir('.runtime', { 'worker.js': fakeFile('worker.js', 'x') }),
      '.vercel': fakeDir('.vercel', { 'config.json': fakeFile('config.json', '{}') }),
      coverage: fakeDir('coverage', { 'lcov.info': fakeFile('lcov.info', 'x') }),
      target: fakeDir('target', { 'debug.rs': fakeFile('debug.rs', 'fn main() {}') }),
      public: fakeDir('public', {
        'favicon.svg': fakeFile('favicon.svg', '<svg/>'),
        monaco: fakeDir('monaco', { vs: fakeDir('vs', { 'loader.js': fakeFile('loader.js', 'x') }) }),
        wasm: fakeDir('wasm', { 'a.js': fakeFile('a.js', 'x') }),
        esbuild: fakeDir('esbuild', { 'b.js': fakeFile('b.js', 'x') }),
      }),
    });

    const { files } = await readFolder(root);

    expect(Object.keys(files).sort()).toEqual([
      'public/favicon.svg',
      'src/App.tsx',
      'src/__tests__/App.test.tsx',
    ]);
  });

  it('помечает бинарный текст и слишком большой файл как пропущенные', async () => {
    const root = fakeDir('project', {
      'broken.ts': fakeFile('broken.ts', 'const a = \u0000;'),
      'huge.ts': fakeFile('huge.ts', 'x'.repeat(20)),
      'ok.ts': fakeFile('ok.ts', 'ok'),
    });

    const { files, skipped } = await readFolder(root, { maxChars: 10 });

    expect(Object.keys(files)).toEqual(['ok.ts']);
    expect(skipped).toEqual(['broken.ts', 'huge.ts']);
  });
});

describe('writeFolder', () => {
  it('создаёт подкаталоги и пишет содержимое', async () => {
    const root = fakeDir('project');

    const { written, failed } = await writeFolder(root, {
      'src/App.tsx': 'export default 2;',
      'src/components/Button.tsx': 'export const Button = 1;',
    });

    expect(failed).toEqual([]);
    expect(written).toHaveLength(2);

    const src = root.entries.src as FakeDirectory;
    expect((src.entries['App.tsx'] as FakeFile).content).toBe('export default 2;');

    const components = src.entries.components as FakeDirectory;
    expect((components.entries['Button.tsx'] as FakeFile).content).toBe('export const Button = 1;');
  });

  it('не пишет в служебные каталоги', async () => {
    const root = fakeDir('project');
    const { written, failed } = await writeFolder(root, { 'node_modules/x.js': 'nope' });

    expect(written).toEqual([]);
    expect(failed).toEqual(['node_modules/x.js']);
  });
});

describe('ensureFolderPermission', () => {
  it('уважает выданное разрешение', async () => {
    const handle = fakeDir('project');
    handle.queryPermission = async () => 'granted';

    expect(await ensureFolderPermission(handle)).toBe(true);
  });

  it('спрашивает разрешение, если оно не выдано', async () => {
    const handle = fakeDir('project');
    let requested = 0;
    handle.queryPermission = async () => 'prompt';
    handle.requestPermission = async () => {
      requested += 1;
      return 'granted';
    };

    expect(await ensureFolderPermission(handle)).toBe(true);
    expect(requested).toBe(1);
  });

  it('возвращает false при отказе', async () => {
    const handle = fakeDir('project');
    handle.queryPermission = async () => 'denied';
    handle.requestPermission = async () => 'denied';

    expect(await ensureFolderPermission(handle)).toBe(false);
  });

  it('считает доступным handle без методов разрешений', async () => {
    expect(await ensureFolderPermission(fakeDir('project'))).toBe(true);
  });
});
