import { describe, expect, it } from 'vitest';

import {
  FILE_PAGE_CHARS,
  lineRangeNote,
  readKey,
  readPageKey,
  takeLineRange,
} from '../file-page';
import {
  findOutlineEntry,
  formatFileOutline,
  missingSymbolMessage,
  outlineFile,
  readSymbolFragment,
  symbolBlockEnd,
} from '../file-outline';

const SAMPLE = [
  "import { useState } from 'react';",
  '',
  'export function calculateTotal(items: number[]): number {',
  '  return items.reduce((sum, item) => sum + item, 0);',
  '}',
  '',
  'export class Cart {',
  '  add(item: number) {',
  '    return item;',
  '  }',
  '}',
  '',
  'export const EMPTY_CART = 0;',
].join('\n');

describe('takeLineRange', () => {
  it('отдаёт строки start..end с подписью границ', () => {
    const range = takeLineRange(SAMPLE, 3, 5);

    expect(range.text).toContain('export function calculateTotal');
    expect(range.text.split('\n')).toHaveLength(3);
    expect(range.next).toBe(6);
    expect(lineRangeNote('src/cart.ts', range)).toContain('показаны строки 3–5 из 13');
    expect(lineRangeNote('src/cart.ts', range)).toContain('start: 6');
  });

  it('без end читает до конца файла и говорит, что файл кончился', () => {
    const range = takeLineRange(SAMPLE, 12, undefined);

    expect(range.text).toContain('EMPTY_CART');
    expect(range.next).toBeNull();
    expect(lineRangeNote('src/cart.ts', range)).toContain('это конец файла');
  });

  it('файл целиком по строкам подписывается как полный', () => {
    const range = takeLineRange(SAMPLE, 1, 13);

    expect(lineRangeNote('src/cart.ts', range)).toContain('файл показан целиком');
  });

  it('start за концом файла честно сообщает об этом', () => {
    const range = takeLineRange(SAMPLE, 999, 1000);

    expect(range.pastEnd).toBe(true);
    expect(range.text).toBe('');
    expect(lineRangeNote('src/cart.ts', range)).toContain('за концом файла');
  });

  it('не отдаёт больше лимита символов: продолжение — со следующей строки', () => {
    const long = Array.from({ length: 40 }, (_, index) => `${index + 1}: ${'x'.repeat(300)}`).join(
      '\n',
    );

    const range = takeLineRange(long, 1, 40);

    expect(range.shown).toBeLessThanOrEqual(FILE_PAGE_CHARS);
    expect(range.end).toBeLessThan(40);
    expect(range.next).toBe(range.end + 1);
  });
});

describe('readPageKey', () => {
  it('различает offset, строки, оглавление и символ', () => {
    expect(readPageKey({ path: 'src/App.tsx' })).toBe('');
    expect(readPageKey({ path: 'src/App.tsx', offset: 6000 })).toBe('6000');
    expect(readPageKey({ path: 'src/App.tsx', start: 10, end: 40 })).toBe('L10-40');
    expect(readPageKey({ path: 'src/App.tsx', outline: true })).toBe('outline');
    expect(readPageKey({ path: 'src/App.tsx', symbol: 'Cart' })).toBe('symbol:cart');
  });

  it('ключ чтения различает фрагменты одного файла', () => {
    expect(readKey('src/App.tsx', '')).toBe('src/App.tsx');
    expect(readKey('src/App.tsx', 'L10-40')).toBe('src/App.tsx#L10-40');
    expect(readKey('src/App.tsx', '6000')).not.toBe(readKey('src/App.tsx', 'L10-'));
  });
});

describe('оглавление файла', () => {
  it('находит функции, классы и константы с номерами строк', () => {
    const entries = outlineFile(SAMPLE);

    expect(entries).toEqual([
      { line: 3, kind: 'функция', name: 'calculateTotal' },
      { line: 7, kind: 'класс', name: 'Cart' },
      { line: 13, kind: 'константа', name: 'EMPTY_CART' },
    ]);
  });

  it('понимает Python, Rust и Go', () => {
    const python = outlineFile(['def total(items):', '    return 0'].join('\n'));
    const rust = outlineFile(['pub async fn run() {}', 'struct Config {}'].join('\n'));
    const go = outlineFile(['func (r *Repo) Save() error {', '  return nil', '}'].join('\n'));

    expect(python).toEqual([{ line: 1, kind: 'функция', name: 'total' }]);
    expect(rust).toEqual([
      { line: 1, kind: 'функция', name: 'run' },
      { line: 2, kind: 'структура', name: 'Config' },
    ]);
    expect(go).toEqual([{ line: 1, kind: 'функция', name: 'Save' }]);
  });

  it('текст оглавления подсказывает, как взять фрагмент', () => {
    const text = formatFileOutline('src/cart.ts', SAMPLE);

    expect(text).toContain('оглавление (строк 13, объявлений 3)');
    expect(text).toContain('3: функция calculateTotal');
    expect(text).toContain('read_file с symbol');
  });

  it('пустое оглавление ведёт к чтению по строкам', () => {
    const text = formatFileOutline('src/data.txt', 'просто текст\nбез объявлений');

    expect(text).toContain('оглавление пустое');
    expect(text).toContain('start/end');
  });
});

describe('readSymbolFragment', () => {
  it('отдаёт объявление функции целиком по имени', () => {
    const fragment = readSymbolFragment('src/cart.ts', SAMPLE, 'calculateTotal');

    expect(fragment?.entry.line).toBe(3);
    expect(fragment?.range.text.split('\n')).toEqual([
      'export function calculateTotal(items: number[]): number {',
      '  return items.reduce((sum, item) => sum + item, 0);',
      '}',
    ]);
  });

  it('находит класс и его методы по имени', () => {
    const fragment = readSymbolFragment('src/cart.ts', SAMPLE, 'Cart');

    expect(fragment?.range.text).toContain('export class Cart {');
    expect(fragment?.range.text.trimEnd().endsWith('}')).toBe(true);
  });

  it('для Python блок считается по отступу', () => {
    const python = ['def total(items):', '    result = 0', '    return result', '', 'total([])'].join(
      '\n',
    );

    const fragment = readSymbolFragment('main.py', python, 'total');
    expect(fragment?.range.text).toBe(
      ['def total(items):', '    result = 0', '    return result'].join('\n'),
    );
  });

  it('неизвестный символ подсказывает outline и search_code', () => {
    expect(readSymbolFragment('src/cart.ts', SAMPLE, 'nope')).toBeNull();
    expect(missingSymbolMessage('src/cart.ts', 'nope')).toContain('outline: true');
  });

  it('однострочное объявление не захватывает соседние строки', () => {
    const lines = ['export type Id = string;', 'export const FLAG = true;'];
    expect(symbolBlockEnd(lines, 0)).toBe(0);
    expect(findOutlineEntry(outlineFile(lines.join('\n')), 'id')?.name).toBe('Id');
  });
});
