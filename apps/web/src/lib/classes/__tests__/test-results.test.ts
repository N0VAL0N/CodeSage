import { describe, expect, it } from 'vitest';

import {
  firstTestFailure,
  parseSubmissionReport,
  summarizeHiddenTests,
} from '../test-results';

describe('parseSubmissionReport', () => {
  it('нормализует план, запросы и обрезает лишние поля', () => {
    const report = parseSubmissionReport({
      plan: {
        startNodeId: 'research',
        nodes: {
          research: {
            id: 'research',
            title: 'Исследование',
            instruction: 'Изучи файлы',
            files: ['src/App.tsx'],
            status: 'done',
            onSuccess: 'fix',
            unknown: true,
          },
        },
      },
      requests: [
        { role: 'user', text: 'найди ошибку', at: 1 },
        { role: 'system', text: 'не должно попасть' },
        { role: 'assistant', text: 'вижу проблему' },
      ],
      events: [{ name: 'read_file', detail: 'src/App.tsx' }],
      usage: { promptTokens: 120, completionTokens: 30, cacheHitTokens: 100, cacheMissTokens: 20 },
      secret: 'x',
    });

    expect(report).not.toBeNull();
    expect(report?.plan?.nodes.research?.status).toBe('done');
    expect(report?.requests).toHaveLength(2);
    expect(report?.events).toEqual([{ name: 'read_file', detail: 'src/App.tsx' }]);
    expect(report?.usage).toEqual({
      promptTokens: 120,
      completionTokens: 30,
      cacheHitTokens: 100,
      cacheMissTokens: 20,
    });
    expect(report?.source).toBe('client');
    expect('secret' in (report as object)).toBe(false);
  });

  it('сохраняет note, checkedAt и серверный источник', () => {
    const report = parseSubmissionReport({
      source: 'server',
      note: 'src/math.ts: ошибка сборки',
      checkedAt: '2026-12-12T10:00:00.000Z',
      tests: [{ name: 'add', status: 'failed', message: 'ожидалось 3' }],
    });

    expect(report).toMatchObject({
      source: 'server',
      note: 'src/math.ts: ошибка сборки',
      checkedAt: '2026-12-12T10:00:00.000Z',
    });
    expect(report?.tests).toHaveLength(1);
  });

  it('сохраняет историю попыток и сигналы анти-чита', () => {
    const report = parseSubmissionReport({
      attempts: [
        { at: '2026-12-12T10:00:00.000Z', status: 'failed', testsPassed: 1, testsTotal: 3, files: 2 },
        { at: '2026-12-12T10:05:00.000Z', status: 'passed', testsPassed: 3, testsTotal: 3, files: 2 },
      ],
      antiCheat: {
        startedAt: '2026-12-12T09:59:00.000Z',
        elapsedMs: 60000,
        pasteCount: 2,
        pasteChars: 120,
        copyCount: 1,
        suspicious: true,
        reasons: ['вставлено 120 символов'],
      },
    });

    expect(report?.attempts).toHaveLength(2);
    expect(report?.attempts?.[1].status).toBe('passed');
    expect(report?.antiCheat).toMatchObject({
      suspicious: true,
      pasteChars: 120,
      reasons: ['вставлено 120 символов'],
    });
  });

  it('сохраняет попытку наставника: уровень подсказки и её исчерпание', () => {
    const report = parseSubmissionReport({
      mentor: {
        stepId: 'step-1',
        attempts: 3,
        hintLevel: 2,
        hint: 'Посмотри на условие цикла',
        exhausted: true,
        secret: 'лишнее поле',
      },
      requests: [
        { role: 'user', text: 'не работает тест' },
        { role: 'assistant', text: 'проверь границу цикла' },
      ],
    });

    expect(report?.mentor).toEqual({
      stepId: 'step-1',
      attempts: 3,
      hintLevel: 2,
      hint: 'Посмотри на условие цикла',
      exhausted: true,
    });
    expect(report?.requests?.[1].text).toBe('проверь границу цикла');
  });

  it('возвращает null для не-объекта', () => {
    expect(parseSubmissionReport(null)).toBeNull();
    expect(parseSubmissionReport('[]')).toBeNull();
  });
});

describe('summarizeHiddenTests', () => {
  it('считает пройденные и проваленные', () => {
    expect(
      summarizeHiddenTests([
        { name: 'a', status: 'passed' },
        { name: 'b', status: 'failed', message: 'ожидалось 2' },
      ]),
    ).toEqual({ total: 2, passed: 1, failed: 1 });
  });

  it('отдаёт первую ошибку без кода теста', () => {
    expect(
      firstTestFailure([
        { name: 'a', status: 'passed' },
        { name: 'b', status: 'failed', message: 'ожидалось 2, получено 3' },
      ]),
    ).toBe('Тест «b»: ожидалось 2, получено 3');
  });
});
