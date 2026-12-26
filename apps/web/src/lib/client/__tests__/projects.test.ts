import { afterEach, describe, expect, it } from 'vitest';

import {
  LEGACY_PROJECT_META_PREFIX,
  PROJECT_META_PREFIX,
  loadProjectSnapshot,
  saveProjectSnapshot,
} from '../projects';
import type { ProjectSession } from '../session-storage';

interface MemoryWindow {
  localStorage: {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
    removeItem: (key: string) => void;
  };
}

function installWindow() {
  const map = new Map<string, string>();
  const storage: MemoryWindow['localStorage'] = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };

  (globalThis as unknown as { window?: MemoryWindow }).window = { localStorage: storage };
  return map;
}

function session(id: string): ProjectSession {
  return {
    sessionId: id,
    name: 'Тестовый проект',
    skeletonText: 'files: 1',
    masks: [],
    estimatedTokens: 10,
    files: 1,
    totalBytes: 100,
    createdAt: 1,
  };
}

afterEach(() => {
  delete (globalThis as unknown as { window?: MemoryWindow }).window;
});

describe('метаданные проектов', () => {
  it('пишутся под codesage:project-meta и мигрируют старый ключ', () => {
    const map = installWindow();
    const id = 'legacy-project';
    map.set(`${LEGACY_PROJECT_META_PREFIX}${id}`, JSON.stringify(session(id)));

    const loaded = loadProjectSnapshot(id);

    expect(loaded?.name).toBe('Тестовый проект');
    expect(map.has(`${PROJECT_META_PREFIX}${id}`)).toBe(true);
    expect(map.has(`${LEGACY_PROJECT_META_PREFIX}${id}`)).toBe(false);
  });

  it('не путает снимок файлов под старым префиксом с метаданными', () => {
    const map = installWindow();
    const id = 'files-project';
    const filesSnapshot = JSON.stringify({
      version: 1,
      savedAt: 10,
      files: { 'src/App.tsx': 'export {}' },
    });
    map.set(`${LEGACY_PROJECT_META_PREFIX}${id}`, filesSnapshot);

    expect(loadProjectSnapshot(id)).toBeNull();
    expect(map.get(`${LEGACY_PROJECT_META_PREFIX}${id}`)).toBe(filesSnapshot);

    saveProjectSnapshot(session(id));
    expect(map.has(`${PROJECT_META_PREFIX}${id}`)).toBe(true);
    // Снимок файлов не удалён: его ведёт persistence.ts.
    expect(map.get(`${LEGACY_PROJECT_META_PREFIX}${id}`)).toBe(filesSnapshot);
  });
});
