import { describe, it, expect } from 'vitest';
import {
  MAX_FILE_CHARS,
  MAX_SNAPSHOT_CHARS,
  WORKSPACE_STORAGE_KEY,
  buildSnapshot,
  clearProjectWorkspace,
  clearWorkspace,
  isWorkspacePath,
  loadProjectWorkspace,
  loadWorkspace,
  projectFilesKey,
  saveProjectWorkspace,
  saveWorkspace,
  type SnapshotStorage,
} from '../persistence';

/** Заглушка localStorage с необязательной квотой: именно квота ломает наивный подход. */
function memoryStorage(quotaChars: number = Number.MAX_SAFE_INTEGER) {
  const map = new Map<string, string>();

  const storage: SnapshotStorage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      if (value.length > quotaChars) {
        throw new Error('QuotaExceededError');
      }
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };

  return { storage, map };
}

describe('isWorkspacePath', () => {
  it('отбрасывает служебные каталоги и пустые пути', () => {
    expect(isWorkspacePath('src/App.tsx')).toBe(true);
    expect(isWorkspacePath('/src/main.tsx')).toBe(true);
    expect(isWorkspacePath('src/__tests__/App.test.tsx')).toBe(true);
    expect(isWorkspacePath('node_modules/react/index.js')).toBe(false);
    expect(isWorkspacePath('.git/config')).toBe(false);
    expect(isWorkspacePath('dist/bundle.js')).toBe(false);
    expect(isWorkspacePath('')).toBe(false);
  });

  it('не пускает тулчейны, кэши и сгенерированные ассеты в снимок', () => {
    for (const path of [
      '.turbo/cache/a.json',
      '.runtime/worker.js',
      '.vercel/config.json',
      'coverage/lcov.info',
      'apps/desktop/src-tauri/target/debug.rs',
      '.next/types/routes.d.ts',
      'apps/web/public/monaco/vs/loader.js',
      'public/wasm/a.js',
      'public/esbuild/b.js',
    ]) {
      expect(isWorkspacePath(path), path).toBe(false);
    }
  });
});

describe('buildSnapshot', () => {
  it('складывает файлы и запоминает, что не вошло', () => {
    const { snapshot, skipped, totalChars } = buildSnapshot(
      [
        ['src/App.tsx', 'export default 1;'],
        ['node_modules/x.js', 'nope'],
        ['big.ts', 'x'.repeat(MAX_FILE_CHARS + 1)],
      ],
      1_000,
    );

    expect(Object.keys(snapshot.files)).toEqual(['src/App.tsx']);
    expect(snapshot.savedAt).toBe(1_000);
    expect(skipped).toEqual(['node_modules/x.js', 'big.ts']);
    expect(totalChars).toBe('export default 1;'.length);
  });

  it('держит бюджет: крупные файлы вылетают первыми', () => {
    const chunk = 'a'.repeat(600_000);
    const { snapshot, skipped, totalChars } = buildSnapshot([
      ['one.ts', chunk],
      ['two.ts', chunk],
      ['three.ts', chunk],
      ['small.ts', 'small'],
    ]);

    expect(totalChars).toBeLessThanOrEqual(MAX_SNAPSHOT_CHARS);
    expect(Object.keys(snapshot.files).length).toBeLessThan(4);
    expect(snapshot.files['small.ts']).toBe('small');
    expect(skipped.length).toBeGreaterThan(0);
  });
});

describe('saveWorkspace / loadWorkspace', () => {
  it('переживает перезапись: снимок читается тем же содержимым', () => {
    const { storage } = memoryStorage();
    const { snapshot } = buildSnapshot([['src/App.tsx', 'const a = 1;']], 42);

    expect(saveWorkspace(snapshot, storage)).toBe(true);

    const restored = loadWorkspace(storage);
    expect(restored?.files).toEqual({ 'src/App.tsx': 'const a = 1;' });
    expect(restored?.savedAt).toBe(42);
  });

  it('обрезает снимок, если не влез в квоту', () => {
    const { storage } = memoryStorage(300);
    const { snapshot } = buildSnapshot([
      ['big.ts', 'x'.repeat(400)],
      ['small.ts', 'y'.repeat(50)],
    ]);

    expect(saveWorkspace(snapshot, storage)).toBe(true);

    const restored = loadWorkspace(storage);
    expect(Object.keys(restored?.files ?? {})).toEqual(['small.ts']);
  });

  it('отдаёт false, если место кончилось полностью', () => {
    const { storage } = memoryStorage(10);
    const { snapshot } = buildSnapshot([['a.ts', 'x'.repeat(100)]]);

    expect(saveWorkspace(snapshot, storage)).toBe(false);
  });

  it('не падает на мусоре в localStorage', () => {
    const { storage, map } = memoryStorage();

    map.set(WORKSPACE_STORAGE_KEY, 'not-json');
    expect(loadWorkspace(storage)).toBeNull();

    map.set(WORKSPACE_STORAGE_KEY, JSON.stringify({ version: 2, files: {} }));
    expect(loadWorkspace(storage)).toBeNull();

    map.set(WORKSPACE_STORAGE_KEY, JSON.stringify({ version: 1, files: { 'a.ts': 1 } }));
    expect(loadWorkspace(storage)).toBeNull();
  });

  it('clearWorkspace убирает ключ', () => {
    const { storage, map } = memoryStorage();
    const { snapshot } = buildSnapshot([['a.ts', 'x']]);

    saveWorkspace(snapshot, storage);
    clearWorkspace(storage);

    expect(map.has(WORKSPACE_STORAGE_KEY)).toBe(false);
  });

  it('без storage (SSR или приватный режим) не бросает', () => {
    expect(loadWorkspace(null)).toBeNull();
    expect(saveWorkspace({ version: 1, savedAt: 0, files: {} }, null)).toBe(false);
    expect(() => clearWorkspace(null)).not.toThrow();
  });

  it('хранит файлы проектов под отдельными ключами и не смешивает их', () => {
    const { storage, map } = memoryStorage();
    const a = buildSnapshot([['src/App.tsx', 'проект A']], 1).snapshot;
    const b = buildSnapshot([['src/App.tsx', 'проект B']], 2).snapshot;

    expect(saveProjectWorkspace('project-a', a, storage)).toBe(true);
    expect(saveProjectWorkspace('project-b', b, storage)).toBe(true);

    expect(projectFilesKey('project-a')).toBe('codesage:project:project-a');
    expect(loadProjectWorkspace('project-a', storage)?.files['src/App.tsx']).toBe('проект A');
    expect(loadProjectWorkspace('project-b', storage)?.files['src/App.tsx']).toBe('проект B');
    expect(loadProjectWorkspace('missing', storage)).toBeNull();
    expect(map.has(WORKSPACE_STORAGE_KEY)).toBe(false);

    clearProjectWorkspace('project-a', storage);
    expect(loadProjectWorkspace('project-a', storage)).toBeNull();
    expect(loadProjectWorkspace('project-b', storage)?.files['src/App.tsx']).toBe('проект B');
  });
});
