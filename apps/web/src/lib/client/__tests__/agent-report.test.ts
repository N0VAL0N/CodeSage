import { afterEach, describe, expect, it, vi } from 'vitest';

import { appendAgentTurn, appendMentorTurn, getAgentReportSnapshot } from '../agent-report';

/** localStorage-заглушка: модуль читает `window.localStorage` и кэширует по сырой строке. */
function stubStorage() {
  const map = new Map<string, string>();

  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
      removeItem: (key: string) => {
        map.delete(key);
      },
    },
  });

  return map;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('отчёт сессии для преподавателя', () => {
  it('пишет ход наставника: запрос, ответ, токены и попытку на шаге', () => {
    stubStorage();

    appendMentorTurn('lesson-1', {
      request: 'почему тест падает?',
      response: 'проверь границу цикла',
      usage: { promptTokens: 120, completionTokens: 30, cacheHitTokens: 100, cacheMissTokens: 20 },
      attempt: {
        stepId: 'step-1',
        attempts: 2,
        hintLevel: 1,
        hint: 'посмотри на условие',
        exhausted: false,
      },
    });

    const report = getAgentReportSnapshot('lesson-1');

    expect(report.requests).toHaveLength(2);
    expect(report.requests[0]).toMatchObject({ role: 'user', text: 'почему тест падает?' });
    expect(report.requests[1]).toMatchObject({ role: 'assistant', text: 'проверь границу цикла' });
    expect(report.usage).toEqual({
      promptTokens: 120,
      completionTokens: 30,
      cacheHitTokens: 100,
      cacheMissTokens: 20,
    });
    expect(report.mentor).toEqual({
      stepId: 'step-1',
      attempts: 2,
      hintLevel: 1,
      hint: 'посмотри на условие',
      exhausted: false,
    });
  });

  it('суммирует токены и не теряет попытку, если новый ход пришёл без неё', () => {
    stubStorage();

    appendMentorTurn('lesson-2', {
      request: 'первый вопрос',
      response: 'первый ответ',
      usage: { promptTokens: 10, completionTokens: 5 },
      attempt: { stepId: null, attempts: 1, hintLevel: 0, hint: null, exhausted: false },
    });
    appendMentorTurn('lesson-2', {
      request: 'второй вопрос',
      response: 'второй ответ',
      usage: { promptTokens: 20, completionTokens: 7 },
    });

    const report = getAgentReportSnapshot('lesson-2');

    expect(report.requests).toHaveLength(4);
    expect(report.usage.promptTokens).toBe(30);
    expect(report.usage.completionTokens).toBe(12);
    expect(report.mentor?.attempts).toBe(1);
  });

  it('ход агента пишет запросы и события, а mentor остаётся пустым', () => {
    stubStorage();

    appendAgentTurn('dev-1', {
      request: 'добавь кнопку',
      response: 'готово',
      events: [{ name: 'create_file', detail: 'src/App.tsx' }],
      usage: { promptTokens: 50, completionTokens: 10 },
    });

    const report = getAgentReportSnapshot('dev-1');

    expect(report.requests).toHaveLength(2);
    expect(report.events).toEqual([{ name: 'create_file', detail: 'src/App.tsx' }]);
    expect(report.mentor).toBeNull();
  });

  it('без записи и на мусоре в localStorage отдаёт пустой отчёт', () => {
    const map = stubStorage();
    expect(getAgentReportSnapshot('нет-сессии')).toEqual({
      requests: [],
      events: [],
      usage: { promptTokens: 0, completionTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0 },
      mentor: null,
    });

    map.set('codesage:agent-reports:v1', 'not-json');
    expect(getAgentReportSnapshot('нет-сессии').requests).toEqual([]);
  });
});
