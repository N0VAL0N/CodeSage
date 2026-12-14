import { describe, expect, it } from 'vitest';

import { PatchStreamTracker, patchKey } from '../stream';

describe('PatchStreamTracker', () => {
  it('отдаёт патч только после закрывающей строки REPLACE и не дублирует его', () => {
    const tracker = new PatchStreamTracker();
    const parts = [
      'Готово.\n\nsrc/App.tsx\n```tsx\n<<<<<<< SEARCH\nconst count = 0;\n',
      '=======\nconst count = 1;\n',
      '>>>>>>> REPLACE\n```\n',
      '\nПроверь сборку.',
    ];

    expect(tracker.push(parts[0])).toEqual([]);
    expect(tracker.push(parts[1])).toEqual([]);
    expect(tracker.push(parts[2])).toEqual([
      { filePath: 'src/App.tsx', search: 'const count = 0;', replace: 'const count = 1;', explanation: '' },
    ]);
    expect(tracker.push(parts[3])).toEqual([]);
  });

  it('отдаёт несколько патчей по мере завершения каждого блока', () => {
    const tracker = new PatchStreamTracker();
    const first = ['src/a.ts', '<<<<<<< SEARCH', 'a', '=======', 'b', '>>>>>>> REPLACE'].join('\n');
    const second = ['src/b.ts', '<<<<<<< SEARCH', 'c', '=======', 'd', '>>>>>>> REPLACE'].join('\n');

    expect(tracker.push(first)).toHaveLength(1);
    expect(tracker.push(`\n\n${second}`)).toEqual([
      expect.objectContaining({ filePath: 'src/b.ts', search: 'c', replace: 'd' }),
    ]);
  });

  it('сбрасывается между раундами и терпит незавершённый блок', () => {
    const tracker = new PatchStreamTracker();
    expect(tracker.push('src/a.ts\n<<<<<<< SEARCH\na\n=======\nb')).toEqual([]);

    tracker.reset();
    expect(
      tracker.push(['src/a.ts', '<<<<<<< SEARCH', 'a', '=======', 'b', '>>>>>>> REPLACE'].join('\n')),
    ).toHaveLength(1);
  });

  it('patchKey различает файлы и совпадает для одинакового блока', () => {
    const patch = { search: 'a', replace: 'b', explanation: '' };
    expect(patchKey(patch, 'src/App.tsx')).toBe(patchKey({ ...patch }, 'src/App.tsx'));
    expect(patchKey({ ...patch, filePath: 'src/a.ts' }, 'src/App.tsx')).not.toBe(
      patchKey(patch, 'src/App.tsx'),
    );
  });
});
