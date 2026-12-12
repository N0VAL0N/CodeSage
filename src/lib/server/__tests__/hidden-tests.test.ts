import { afterAll, describe, expect, it } from 'vitest';

import type { AssignmentFile, HiddenTest } from '@/lib/classes/assignment-logic';
import { runHiddenTests, shutdownHiddenTestCompiler } from '../hidden-tests';

const files = (entries: Array<[string, string]>): AssignmentFile[] =>
  entries.map(([path, content]) => ({ path, content }));

const tests = (entries: Array<[string, string]>): HiddenTest[] =>
  entries.map(([name, code]) => ({ name, code }));

afterAll(async () => {
  await shutdownHiddenTestCompiler();
});

describe('runHiddenTests', () => {
  it('собирает TypeScript и прогоняет проходящий тест', async () => {
    const result = await runHiddenTests(
      files([
        [
          'src/math.ts',
          'export function add(a: number, b: number): number { return a + b; }',
        ],
      ]),
      tests([['add', 'expect(add(1, 2)).toBe(3)']]),
    );

    expect(result.notes).toEqual([]);
    expect(result.passed).toBe(true);
    expect(result.tests).toEqual([
      expect.objectContaining({ name: 'add', status: 'passed' }),
    ]);
  });

  it('возвращает failed с сообщением матчера', async () => {
    const result = await runHiddenTests(
      files([['src/math.ts', 'export const add = (a: number, b: number) => a - b;']]),
      tests([['add', 'expect(add(1, 2)).toBe(3)']]),
    );

    expect(result.passed).toBe(false);
    expect(result.tests[0]).toMatchObject({ name: 'add', status: 'failed' });
    expect(result.tests[0]?.message).toContain('ожидалось 3');
  });

  it('резолвит относительные импорты внутри сдачи', async () => {
    const result = await runHiddenTests(
      files([
        ['src/math.ts', 'export function add(a: number, b: number) { return a + b; }'],
        [
          'src/main.ts',
          "import { add } from './math';\nexport const total = add(2, 2);",
        ],
      ]),
      tests([['total', 'expect(total).toBe(4)']]),
    );

    expect(result.passed).toBe(true);
  });

  it('исполняет код без process и require', async () => {
    const result = await runHiddenTests(
      files([['src/env.ts', 'export const safe = 1;']]),
      tests([
        [
          'sandbox',
          "expect(typeof process).toBe('undefined');\nexpect(typeof require).toBe('undefined');",
        ],
      ]),
    );

    expect(result.passed).toBe(true);
  });

  it('не отдаёт студенческому модулю harness и process', async () => {
    const result = await runHiddenTests(
      files([
        [
          'src/cheat.ts',
          [
            'if (typeof expect !== "undefined") throw new Error("expect visible");',
            'if (typeof __scope !== "undefined") throw new Error("scope visible");',
            'export const hasProcess = typeof process !== "undefined";',
            'export const add = (a: number, b: number) => a + b;',
          ].join('\n'),
        ],
      ]),
      tests([
        ['harness', 'expect(hasProcess).toBe(false)'],
        ['add', 'expect(add(2, 2)).toBe(4)'],
      ]),
    );

    expect(result.passed).toBe(true);
    expect(result.notes).toEqual([]);
  });

  it('останавливает бесконечный цикл по таймауту', async () => {
    const result = await runHiddenTests(
      files([['src/loop.ts', 'export const spinner = () => { while (true) {} };']]),
      tests([['loop', 'spinner()']]),
    );

    expect(result.passed).toBe(false);
    expect(result.tests[0]?.message).toMatch(/лимит|мс/);
  }, 15_000);

  it('не падает на синтаксической ошибке в файле', async () => {
    const result = await runHiddenTests(
      files([['src/broken.ts', 'export const x = ;']]),
      tests([['x', 'expect(x).toBe(1)']]),
    );

    expect(result.passed).toBe(false);
    expect(result.notes.length).toBeGreaterThan(0);
  });
});
