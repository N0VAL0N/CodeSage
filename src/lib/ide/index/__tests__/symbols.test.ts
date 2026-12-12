import { describe, expect, it } from 'vitest';

import { parseSource } from '@/lib/core/parser/parser';
import {
  SymbolIndex,
  extractSymbols,
  formatSymbolMatches,
  isIndexableFile,
  type CodeSymbol,
} from '../symbols';

describe('extractSymbols', () => {
  it('находит функции, классы, методы, интерфейсы и типы', async () => {
    const parsed = await parseSource(
      'src/cart.ts',
      [
        'export interface CartItem { id: string }',
        'export type Total = number;',
        'export function calculateTotal(items: CartItem[]): number { return items.length; }',
        'export class Cart {',
        '  add() {}',
        '}',
        'export const useCart = () => new Cart();',
        'enum Kind { A }',
      ].join('\n'),
    );

    const symbols = extractSymbols(parsed);
    const names = symbols.map((symbol) => symbol.name);

    expect(names).toEqual(
      expect.arrayContaining([
        'CartItem',
        'Total',
        'calculateTotal',
        'Cart',
        'Cart.add',
        'useCart',
        'Kind',
      ]),
    );

    const total = symbols.find((symbol) => symbol.name === 'calculateTotal');
    expect(total).toMatchObject({ kind: 'function', path: 'src/cart.ts', line: 3 });
    expect(symbols.find((symbol) => symbol.name === 'Cart.add')?.kind).toBe('method');
  });

  it('не падает на неподдерживаемом файле', () => {
    expect(isIndexableFile('README.md')).toBe(false);
    expect(isIndexableFile('src/App.tsx')).toBe(true);
  });
});

describe('SymbolIndex', () => {
  it('перепарсивает только изменённые файлы и забывает исчезнувшие', async () => {
    let calls = 0;
    const index = new SymbolIndex(async (path) => {
      calls += 1;
      return [{ name: path, kind: 'function', path, line: 1 }];
    });

    const first = await index.update([{ path: 'a.ts', content: 'x' }]);
    expect(first).toMatchObject({ parsed: 1, cached: 0, files: 1 });

    const second = await index.update([{ path: 'a.ts', content: 'x' }]);
    expect(second).toMatchObject({ parsed: 0, cached: 1 });
    expect(calls).toBe(1);

    const third = await index.update([{ path: 'a.ts', content: 'y' }]);
    expect(third).toMatchObject({ parsed: 1, cached: 0 });
    expect(calls).toBe(2);

    const fourth = await index.update([]);
    expect(fourth).toMatchObject({ dropped: 1, files: 0, symbols: 0 });
  });

  it('ищет по имени: точное совпадение выше вхождения, лимит соблюдается', async () => {
    const symbols: CodeSymbol[] = [
      { name: 'total', kind: 'function', path: 'a.ts', line: 1 },
      { name: 'calculateTotal', kind: 'function', path: 'b.ts', line: 2 },
      { name: 'Totals', kind: 'type', path: 'c.ts', line: 3 },
    ];
    const index = new SymbolIndex(async () => symbols);
    await index.update([{ path: 'a.ts', content: 'x' }]);

    expect(index.search('total').map((symbol) => symbol.name)).toEqual([
      'total',
      'Totals',
      'calculateTotal',
    ]);
    expect(index.search('t').length).toBe(0);
  });

  it('поиск по тысяче символов укладывается в 100 мс', async () => {
    const symbols: CodeSymbol[] = Array.from({ length: 1_000 }, (_, index) => ({
      name: `symbol${index}`,
      kind: 'function' as const,
      path: 'big.ts',
      line: index + 1,
    }));
    const index = new SymbolIndex(async () => symbols);
    await index.update([{ path: 'big.ts', content: 'x' }]);

    const started = performance.now();
    const found = index.search('symbol999');
    const elapsed = performance.now() - started;

    expect(found[0]?.name).toBe('symbol999');
    expect(elapsed).toBeLessThan(100);
  });

  it('форматирует ответ инструменту и честно говорит, когда пусто', () => {
    expect(formatSymbolMatches('missing', [], 3)).toContain('не найден');

    const text = formatSymbolMatches('total', [
      { name: 'total', kind: 'function', path: 'src/cart.ts', line: 12 },
    ]);
    expect(text).toContain('src/cart.ts:12 — function total');
  });
});
