import { describe, expect, it } from 'vitest';

import { csvCell, toCsv } from '../report-export';

describe('report export', () => {
  it('экранирует кавычки и запятые', () => {
    expect(csvCell('Иванов, Иван')).toBe('"Иванов, Иван"');
    expect(csvCell('он сказал "да"')).toBe('"он сказал ""да"""');
    expect(csvCell(null)).toBe('""');
  });

  it('добавляет BOM и переводы строк', () => {
    const csv = toCsv([
      ['Студент', 'Тесты'],
      ['Анна', '3/3'],
    ]);

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"Студент","Тесты"');
    expect(csv).toContain('"Анна","3/3"');
    expect(csv.endsWith('\r\n')).toBe(true);
  });
});
