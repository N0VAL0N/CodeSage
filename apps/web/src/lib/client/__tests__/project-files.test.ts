import { describe, expect, it } from 'vitest';

import { readProjectFiles, type PickedFile } from '../project-files';

function picked(path: string, content: string): PickedFile {
  const file = {
    name: path,
    size: content.length,
    text: async () => content,
  };

  return { path, file: file as unknown as File };
}

describe('readProjectFiles', () => {
  it('оставляет в воркспейсе CSS, JSON и разметку', async () => {
    const result = await readProjectFiles([
      picked('src/main.tsx', 'export {};'),
      picked('src/styles.css', 'body { margin: 0; }'),
      picked('package.json', '{"name":"demo"}'),
      picked('index.html', '<div id="root"></div>'),
    ]);

    expect(result.files.map((file) => file.path)).toEqual([
      'index.html',
      'package.json',
      'src/main.tsx',
      'src/styles.css',
    ]);
    expect(result.skipped).toBe(0);
  });

  it('не тащит секреты, зависимости и сгенерированные ассеты', async () => {
    const result = await readProjectFiles([
      picked('.env', 'DEEPSEEK_API_KEY=secret'),
      picked('node_modules/next/index.js', 'module.exports = {};'),
      picked('.turbo/cache/state.json', '{}'),
      picked('public/monaco/vs/loader.js', '/* minified */'),
      picked('src/App.test.tsx', 'export {};'),
      picked('src/App.tsx', 'export {};'),
    ]);

    expect(result.files.map((file) => file.path)).toEqual(['src/App.test.tsx', 'src/App.tsx']);
    expect(result.skipped).toBe(4);
  });
});
