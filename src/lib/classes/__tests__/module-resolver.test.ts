import { describe, expect, it } from 'vitest';

import { normalizeModulePath, resolveModuleRequest } from '../module-resolver';

describe('normalizeModulePath', () => {
  it('убирает ./ и схлопывает ..', () => {
    expect(normalizeModulePath('./src/../src/App.tsx')).toBe('src/App.tsx');
    expect(normalizeModulePath('src\\\\lib\\\\a.ts')).toBe('src/lib/a.ts');
  });
});

describe('resolveModuleRequest', () => {
  const files = new Set(['src/math.ts', 'src/components/index.tsx', 'src/data.json']);
  const exists = (path: string) => files.has(path);

  it('находит относительный импорт без расширения', () => {
    expect(resolveModuleRequest('src/main.ts', './math', exists)).toBe('src/math.ts');
  });

  it('находит index файла в каталоге', () => {
    expect(resolveModuleRequest('src/App.tsx', './components', exists)).toBe(
      'src/components/index.tsx',
    );
  });

  it('не выходит за пределы набора файлов', () => {
    expect(resolveModuleRequest('src/main.ts', '../outside', exists)).toBeNull();
  });

  it('понимает JSON', () => {
    expect(resolveModuleRequest('src/main.ts', './data', exists)).toBe('src/data.json');
  });
});
