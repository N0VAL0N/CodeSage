import { describe, it, expect } from 'vitest';
import { parseAIResponse } from '../parser';
import { patchSummary, toDiffLines, toPatchViews } from '../view';

describe('представление патчей для интерфейса', () => {
  it('раскладывает SEARCH/REPLACE на удалённые и добавленные строки', () => {
    const parsed = parseAIResponse(
      [
        'src/App.tsx',
        '<<<<<<< SEARCH',
        'const count = 0;',
        'const step = 1;',
        '=======',
        'const count = 2;',
        '>>>>>>> REPLACE',
      ].join('\n'),
    );

    const views = toPatchViews(parsed.patches, 'src/App.tsx');

    expect(views).toHaveLength(1);
    expect(views[0].filePath).toBe('src/App.tsx');
    expect(views[0].removed.map((line) => line.text)).toEqual(['const count = 0;', 'const step = 1;']);
    expect(views[0].added.map((line) => line.text)).toEqual(['const count = 2;']);
    expect(views[0].stats).toEqual({ removed: 2, added: 1 });
    expect(views[0].id).toBe('src/App.tsx#1');
  });

  it('подставляет точку входа, если модель не указала файл', () => {
    const views = toPatchViews(
      [{ search: 'a', replace: 'b', explanation: '' }],
      'src/App.tsx',
    );

    expect(views[0].filePath).toBe('src/App.tsx');
    // Сам патч остаётся без filePath: применяет его движок со своей точкой входа.
    expect(views[0].removed[0]).toEqual({ kind: 'removed', text: 'a' });
  });

  it('не считает хвостовой перевод строки отдельной строкой файла', () => {
    expect(toDiffLines('a\nb\n', 'removed').map((line) => line.text)).toEqual(['a', 'b']);
    expect(toDiffLines('', 'added')).toEqual([]);
  });

  it('нормализует CRLF, чтобы дифф из Windows-чата не показывал \\r', () => {
    expect(toDiffLines('a\r\nb', 'added').map((line) => line.text)).toEqual(['a', 'b']);
  });

  it('показывает удаление файла как блок без добавленных строк', () => {
    const views = toPatchViews(
      [{ search: 'export const x = 1;', replace: '', explanation: '', filePath: 'src/x.ts' }],
      'src/App.tsx',
    );

    expect(views[0].stats).toEqual({ removed: 1, added: 0 });
    expect(views[0].added).toEqual([]);
  });

  it('делает уникальные ключи для нескольких блоков одного файла', () => {
    const views = toPatchViews(
      [
        { search: 'a', replace: 'b', explanation: '', filePath: 'src/App.tsx' },
        { search: 'c', replace: 'd', explanation: '', filePath: 'src/App.tsx' },
      ],
      'src/App.tsx',
    );

    expect(views.map((view) => view.id)).toEqual(['src/App.tsx#1', 'src/App.tsx#2']);
  });

  it('считает сводку по файлам и строкам', () => {
    const views = toPatchViews(
      [
        { search: 'a\nb', replace: 'c', explanation: '', filePath: 'src/App.tsx' },
        { search: 'x', replace: 'y\nz', explanation: '', filePath: 'lib/db.ts' },
      ],
      'src/App.tsx',
    );

    expect(patchSummary(views)).toEqual({
      files: ['src/App.tsx', 'lib/db.ts'],
      blocks: 2,
      removed: 3,
      added: 3,
    });
  });
});
