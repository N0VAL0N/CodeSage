import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';

import { buildProjectZip, zipFileName } from '../zip-export';

describe('ZIP-выгрузка проекта', () => {
  it('упаковывает исходники и стили в читаемый архив', () => {
    const archive = buildProjectZip({
      'src/App.tsx': 'export default 1;',
      'src/styles.css': 'body { margin: 0; }',
      'package.json': '{"name":"demo"}',
    });

    const unzipped = unzipSync(archive);
    expect(Object.keys(unzipped).sort()).toEqual([
      'package.json',
      'src/App.tsx',
      'src/styles.css',
    ]);
    expect(strFromU8(unzipped['src/App.tsx'])).toBe('export default 1;');
  });

  it('не выгружает .env и служебные каталоги', () => {
    const archive = buildProjectZip({
      '.env': 'DEEPSEEK_API_KEY=secret',
      'node_modules/pkg/index.js': 'nope',
      '.git/config': 'nope',
      'src/main.ts': 'console.log(1);',
    });

    expect(Object.keys(unzipSync(archive))).toEqual(['src/main.ts']);
  });

  it('делает безопасное ASCII-имя архива', () => {
    expect(zipFileName('Мой проект')).toBe('moi-proekt.zip');
    expect(zipFileName('  ')).toBe('codesage.zip');
    expect(zipFileName('Мой_проект (v2)!')).toBe('moi-proekt-v2.zip');
  });
});
