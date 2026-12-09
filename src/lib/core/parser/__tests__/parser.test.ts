import { describe, it, expect } from 'vitest';
import { parseSource } from '../parser';

describe('parseSource', () => {
  it('парсит JavaScript', () => {
    const result = parseSource('test.js', 'const x = 1;');
    expect(result.language).toBe('javascript');
    expect(result.program).toBeDefined();
    expect(result.program).not.toBeNull();
  });

  it('парсит TypeScript', () => {
    const result = parseSource('test.ts', 'const x: number = 1;');
    expect(result.language).toBe('typescript');
    expect(result.program).toBeDefined();
  });

  it('парсит TSX', () => {
    const result = parseSource(
      'test.tsx',
      'const App = () => <div>Hello</div>;'
    );
    expect(result.language).toBe('tsx');
    expect(result.program).toBeDefined();
  });

  it('кидает ошибку на неизвестном расширении', () => {
    expect(() => parseSource('test.py', 'print(1)')).toThrow(
      'Unsupported file extension: .py'
    );
  });
});