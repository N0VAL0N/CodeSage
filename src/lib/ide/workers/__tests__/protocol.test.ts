import { describe, expect, it } from 'vitest';

import { bundleSources, isBundleSource } from '../protocol';

describe('wasm worker protocol', () => {
  it('передаёт только исходники, которые esbuild умеет читать', () => {
    const files = [
      { path: 'src/main.tsx', content: 'export {}' },
      { path: 'src/App.tsx', content: 'export {}' },
      { path: 'src/data.json', content: '{}' },
      { path: 'README.md', content: '# hi' },
      { path: 'public/logo.png', content: '' },
    ];

    expect(bundleSources(files).map((file) => file.path)).toEqual([
      'src/main.tsx',
      'src/App.tsx',
      'src/data.json',
    ]);
  });

  it('распознаёт расширения без учёта регистра', () => {
    expect(isBundleSource('src/MAIN.TS')).toBe(true);
    expect(isBundleSource('src/App.JSX')).toBe(true);
    expect(isBundleSource('src/App.css')).toBe(false);
  });
});
