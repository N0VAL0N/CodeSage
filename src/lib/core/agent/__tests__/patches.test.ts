import { describe, expect, it, vi } from 'vitest';

import type { CodeSageEngine } from '../../../ide/engine';
import type { CodePatch } from '../../types';
import {
  DEFAULT_PATCH_FILE,
  applyOnePatch,
  consumeLivePatches,
  type LivePatchApplication,
} from '../patches';
import type { AgentToolEvent } from '../tool-events';

function createEngine(files: Record<string, string>): {
  engine: CodeSageEngine;
  store: Record<string, string>;
} {
  const store = { ...files };
  const engine = {
    readFileSync: (path: string) => (path in store ? store[path] : null),
    writeFile: async (path: string, content: string) => {
      store[path] = content;
      return { exitCode: 0, output: '' };
    },
  };
  return { engine: engine as unknown as CodeSageEngine, store };
}

function patch(filePath: string | undefined, search: string, replace: string): CodePatch {
  return { filePath, search, replace, explanation: 'тестовая правка' };
}

describe('applyOnePatch', () => {
  it('применяет патч к VFS и сообщает событием', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'const count = 0;' });
    const events: AgentToolEvent[] = [];

    const outcome = await applyOnePatch(
      engine,
      patch(undefined, 'const count = 0;', 'const count = 1;'),
      vi.fn(),
      (event) => events.push(event),
    );

    expect(outcome).toEqual({ filePath: DEFAULT_PATCH_FILE, ok: true });
    expect(store[DEFAULT_PATCH_FILE]).toBe('const count = 1;');
    expect(events.at(-1)?.detail).toBe('применён');
  });

  it('не применяет патч вне файлов задания', async () => {
    const { engine, store } = createEngine({
      'src/App.tsx': 'код задания',
      'src/Other.tsx': 'чужой код',
    });

    const outcome = await applyOnePatch(
      engine,
      patch('src/Other.tsx', 'чужой код', 'испорченный код'),
      vi.fn(),
      undefined,
      { allowCreateFiles: false, allowedPaths: ['src/App.tsx'] },
    );

    expect(outcome.ok).toBe(false);
    expect(outcome.error).toContain('не входит в задание');
    expect(store['src/Other.tsx']).toBe('чужой код');
  });

  it('сообщает, если файла из патча нет в песочнице', async () => {
    const { engine } = createEngine({});

    const outcome = await applyOnePatch(
      engine,
      patch('src/Ghost.tsx', 'old', 'new'),
      vi.fn(),
    );

    expect(outcome.ok).toBe(false);
    expect(outcome.error).toContain('не найден в песочнице');
  });
});

describe('consumeLivePatches', () => {
  it('сопоставляет потоковые патчи с итоговыми по ключу и не применяет их дважды', () => {
    const livePatch = patch('src/App.tsx', 'old', 'new');
    const samePatch = patch('src/App.tsx', 'old', 'new');
    const freshPatch = patch('src/Other.tsx', 'a', 'b');
    const live: LivePatchApplication[] = [
      { patch: livePatch, outcome: { filePath: 'src/App.tsx', ok: true } },
    ];

    const consumed = consumeLivePatches([samePatch, freshPatch], live);

    expect(consumed.matched).toHaveLength(1);
    expect(consumed.remaining).toEqual([freshPatch]);
    expect(consumed.unmatched).toEqual([]);
  });

  it('возвращает лишние live-патчи как unmatched', () => {
    const live: LivePatchApplication[] = [
      {
        patch: patch('src/App.tsx', 'old', 'new'),
        outcome: { filePath: 'src/App.tsx', ok: true },
      },
    ];

    const consumed = consumeLivePatches([], live);

    expect(consumed.matched).toEqual([]);
    expect(consumed.unmatched).toHaveLength(1);
  });
});
