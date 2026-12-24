import { describe, expect, it } from 'vitest';

import {
  buildCallGraph,
  buildDependencyGraph,
  extractFunctionBlocks,
  impactAnalysis,
} from '../graph';

const files = [
  { path: 'src/main.tsx', content: 'import App from "./App";\nimport "./styles.css";\n' },
  { path: 'src/App.tsx', content: 'import { Button } from "./components/Button";\nexport default function App() { return Button(); }' },
  { path: 'src/components/Button.tsx', content: 'export function Button() { return null; }' },
  { path: 'src/styles.css', content: 'body { margin: 0; }' },
];

describe('граф импортов', () => {
  it('строит рёбра между файлами по относительным импортам', () => {
    const graph = buildDependencyGraph(files);
    const edges = graph.edges.map((edge) => `${edge.from}->${edge.to}`);

    expect(edges).toContain('file:src/main.tsx->file:src/App.tsx');
    expect(edges).toContain('file:src/main.tsx->file:src/styles.css');
    expect(edges).toContain('file:src/App.tsx->file:src/components/Button.tsx');
  });

  it('понимает Python- и C#-импорты', () => {
    const graph = buildDependencyGraph([
      { path: 'app.py', content: 'from utils import add\nimport os\n' },
      { path: 'utils.py', content: 'def add(a, b):\n    return a + b\n' },
      { path: 'Program.cs', content: 'using Demo.Helpers;\n' },
      { path: 'Helpers.cs', content: 'namespace Demo.Helpers { class H {} }' },
    ]);
    expect(graph.edges).toHaveLength(2);
    expect(graph.edges.map((edge) => edge.to)).toEqual(
      expect.arrayContaining(['file:utils.py', 'file:Helpers.cs']),
    );
  });

  it('считает прямое и транзитивное влияние правки', () => {
    const result = impactAnalysis(files, 'src/components/Button.tsx');
    expect(result.direct).toEqual(['src/App.tsx']);
    expect(result.transitive).toEqual(['src/main.tsx']);
  });
});

describe('граф вызовов', () => {
  it('видит вызов функции из тела другой функции', () => {
    const blocks = extractFunctionBlocks({
      path: 'src/math.ts',
      content: 'function add(a: number, b: number) { return a + b; }\nfunction sum() { return add(1, 2); }',
    });
    expect(blocks.map((block) => block.name)).toEqual(['add', 'sum']);

    const graph = buildCallGraph([{ path: 'src/math.ts', content: 'function add() { return 1; }\nfunction sum() { return add(); }' }]);
    expect(graph.edges.some((edge) => edge.from.includes('#sum') && edge.to.includes('#add'))).toBe(true);
    expect(graph.edges.some((edge) => edge.from.includes('#add') && edge.to.includes('#sum'))).toBe(false);
  });

  it('видит вызов в Python по отступам', () => {
    const graph = buildCallGraph([
      { path: 'app.py', content: 'def helper():\n    return 1\n\ndef run():\n    return helper()\n' },
    ]);
    expect(graph.edges.some((edge) => edge.from.includes('#run') && edge.to.includes('#helper'))).toBe(true);
  });
});
