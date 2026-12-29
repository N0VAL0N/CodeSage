import { describe, expect, it } from 'vitest';

import { searchCode, type SearchSource } from '../search';

function source(files: Record<string, string>): SearchSource {
  return {
    files: Object.keys(files),
    readFile: (path) => files[path] ?? null,
  };
}

describe('searchCode', () => {
  it('находит строку и показывает номер строки', () => {
    const result = searchCode('loadCart', source({ 'src/cart.ts': 'export function loadCart() {}\n' }));

    expect(result).toContain('src/cart.ts');
    expect(result).toContain('L1: export function loadCart() {}');
  });

  it('находит файл по имени, даже без совпадений в коде', () => {
    const result = searchCode('cart', source({ 'src/cart.ts': 'const a = 1;' }));

    expect(result).toContain('(совпадение в имени)');
  });

  it('ищет без учёта регистра', () => {
    const result = searchCode('FETCHUSER', source({ 'src/user.ts': 'const fetchUser = () => {};' }));
    expect(result).toContain('fetchUser');
  });

  it('пропускает .git, node_modules и собранные wasm-файлы', () => {
    const result = searchCode(
      'needle',
      source({
        '.git/HEAD': 'needle',
        'node_modules/pkg/index.js': 'needle',
        'public/wasm/tree-sitter.wasm': 'needle',
        'src/app.ts': 'needle',
      }),
    );

    expect(result).toContain('src/app.ts');
    expect(result).not.toContain('node_modules');
    expect(result).not.toContain('.git');
    expect(result).not.toContain('public/wasm');
  });

  it('отказывает на слишком коротком запросе', () => {
    expect(searchCode('a', source({ 'src/a.ts': 'abc' }))).toContain('слишком короткий');
  });

  it('сообщает, когда ничего нет', () => {
    expect(searchCode('zzz', source({ 'src/a.ts': 'abc' }))).toContain('Ничего не найдено');
  });

  it('ограничивает число файлов и длину ответа', () => {
    const files: Record<string, string> = {};
    const line = `${'x'.repeat(180)} needle`;

    for (let index = 0; index < 12; index += 1) {
      files[`src/file${index}.ts`] = [line, line, line, line, line].join('\n');
    }

    const result = searchCode('needle', source(files));

    expect(result.split('src/file').length - 1).toBeLessThanOrEqual(8);
    expect(result).toContain('обрезан');
  });

  it('context показывает строки вокруг совпадения и помечает его', () => {
    const files = {
      'src/cart.ts': [
        'export function total(items: number[]) {',
        '  const clean = items.filter(Boolean);',
        '  return clean.reduce((sum, item) => sum + item, 0);',
        '}',
      ].join('\n'),
    };

    const result = searchCode('reduce', source(files), 1);

    expect(result).toContain('» L3: return clean.reduce');
    expect(result).toContain('  L2: const clean = items.filter(Boolean);');
    expect(result).toContain('  L4: }');
    expect(result).not.toContain('L1:');
  });

  it('context сверх лимита обрезается до SEARCH_CONTEXT_LINES', () => {
    const lines = Array.from({ length: 20 }, (_, index) => `line ${index + 1}`);
    lines[9] = 'needle here';

    const result = searchCode('needle', source({ 'src/big.ts': lines.join('\n') }), 99);

    expect(result).toContain('L7:');
    expect(result).not.toContain('L6:');
    expect(result).toContain('L13:');
    expect(result).not.toContain('L14:');
  });
});
