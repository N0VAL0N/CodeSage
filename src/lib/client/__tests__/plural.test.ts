import { describe, expect, it } from 'vitest';

import { changesLabel, commitsLabel, filesLabel, pluralRu } from '../plural';

describe('русская грамматика счётчиков', () => {
  it('склоняет файлы по числу', () => {
    expect(filesLabel(0)).toBe('0 файлов');
    expect(filesLabel(1)).toBe('1 файл');
    expect(filesLabel(2)).toBe('2 файла');
    expect(filesLabel(5)).toBe('5 файлов');
    expect(filesLabel(11)).toBe('11 файлов');
    expect(filesLabel(21)).toBe('21 файл');
    expect(filesLabel(22)).toBe('22 файла');
  });

  it('склоняет изменения и коммиты', () => {
    expect(changesLabel(1)).toBe('1 изменение');
    expect(changesLabel(2)).toBe('2 изменения');
    expect(changesLabel(5)).toBe('5 изменений');
    expect(commitsLabel(1)).toBe('1 коммит');
    expect(commitsLabel(2)).toBe('2 коммита');
    expect(commitsLabel(7)).toBe('7 коммитов');
  });

  it('не ломается на отрицательных значениях', () => {
    expect(pluralRu(-1, ['файл', 'файла', 'файлов'])).toBe('-1 файл');
  });
});
