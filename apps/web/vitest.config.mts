import { defineConfig } from 'vitest/config';
import path from 'path';

// Контент живёт в packages/content и подключается как workspace-пакет
// `@codesage/content`; tsconfig.paths и алиасы ниже указывают на один и тот же файл.
const content = path.resolve(__dirname, '../../packages/content/src');

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
    passWithNoTests: true,
  },
  resolve: {
    alias: [
      { find: /^@codesage\/content\/curriculum$/, replacement: path.join(content, 'curriculum/index.ts') },
      { find: /^@codesage\/content\/tasks$/, replacement: path.join(content, 'tasks/index.ts') },
      { find: /^@codesage\/content\/tasks\/types$/, replacement: path.join(content, 'tasks/types.ts') },
      { find: /^@codesage\/content\/tutor\/hints$/, replacement: path.join(content, 'tutor/hints.ts') },
      { find: '@', replacement: path.resolve(__dirname, './src') },
    ],
  },
});