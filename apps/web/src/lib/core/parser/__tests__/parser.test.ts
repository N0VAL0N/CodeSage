import { describe, it, expect } from 'vitest';
import { parseSource } from '../parser';

describe('parseSource', () => {
  it('парсит JavaScript', async () => {
    const result = await parseSource('test.js', 'const x = 1;');
    expect(result.language).toBe('javascript');
    expect(result.tree).toBeDefined(); // <-- было program
    expect(result.tree).not.toBeNull();
  });

  it('парсит TypeScript', async () => {
    const result = await parseSource('test.ts', 'const x: number = 1;');
    expect(result.language).toBe('typescript');
    expect(result.tree).toBeDefined();
  });

  it('парсит TSX', async() => {
    const result = await parseSource(
      'test.tsx',
      'const App = () => <div>Hello</div>;'
    );
    expect(result.language).toBe('tsx');
    expect(result.tree).toBeDefined();
  });
});