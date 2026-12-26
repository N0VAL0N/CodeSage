import { describe, it, expect } from 'vitest';
import {
  checkOpenTarget,
  describeBrowserStep,
  extractJson,
  parseBrowserPlan,
} from '../plan';
import { MAX_PLAN_STEPS } from '../protocol';

const plan = (steps: unknown[]) => JSON.stringify({ steps });

describe('parseBrowserPlan', () => {
  it('достаёт JSON из markdown-обёртки и сохраняет порядок шагов', () => {
    const raw = ['Вот план:', '```json', plan([
      { action: 'click', ref: 3, why: 'кнопка' },
      { action: 'assert', ref: 5, text: 'Готово' },
    ]), '```'].join('\n');

    const parsed = parseBrowserPlan(raw);

    expect(parsed.problems).toEqual([]);
    expect(parsed.steps).toEqual([
      { action: 'click', ref: 3, why: 'кнопка' },
      { action: 'assert', ref: 5, text: 'Готово' },
    ]);
  });

  it('выкидывает неизвестные действия и шаги без локатора, объясняя почему', () => {
    const parsed = parseBrowserPlan(plan([
      { action: 'delete_database', ref: 1 },
      { action: 'click' },
      { action: 'type', ref: 2 },
      { action: 'type', ref: 2, text: 'Иван' },
    ]));

    expect(parsed.steps).toEqual([{ action: 'type', ref: 2, text: 'Иван' }]);
    expect(parsed.problems).toHaveLength(3);
    expect(parsed.problems[0]).toContain('delete_database');
  });

  it('запрещает переходы между документами: в песочнице один документ', () => {
    expect(checkOpenTarget('https://evil.example')).toContain('запрещены');
    expect(checkOpenTarget('#cart')).toBeNull();

    const parsed = parseBrowserPlan(plan([
      { action: 'open', target: 'https://evil.example' },
      { action: 'open', target: '#cart' },
    ]));

    expect(parsed.steps).toEqual([{ action: 'open', target: '#cart' }]);
    expect(parsed.problems[0]).toContain('open');
  });

  it('обрезает план до лимита шагов', () => {
    const steps = Array.from({ length: MAX_PLAN_STEPS + 3 }, (_, index) => ({ action: 'click', ref: index + 1 }));
    const parsed = parseBrowserPlan(plan(steps));

    expect(parsed.steps).toHaveLength(MAX_PLAN_STEPS);
    expect(parsed.truncated).toBe(true);
    expect(parsed.problems.at(-1)).toContain(String(MAX_PLAN_STEPS));
  });

  it('не бросает исключение на мусоре от модели', () => {
    expect(parseBrowserPlan('совсем не json').problems).toEqual(['модель вернула не JSON']);
    expect(parseBrowserPlan('```json\n{ broken\n```').problems).toEqual(['JSON не разобрался']);
    expect(parseBrowserPlan('{"steps": 42}').problems).toEqual(['в плане нет массива steps']);
    expect(extractJson('{"steps":[]}')).toBe('{"steps":[]}');
  });
});

describe('describeBrowserStep', () => {
  it('подписывает шаг для человека одной строкой', () => {
    expect(describeBrowserStep({ action: 'click', ref: 4 })).toBe('клик [4]');
    expect(describeBrowserStep({ action: 'type', selector: '#name', text: 'Иван' })).toBe(
      'ввод «Иван» в #name',
    );
    expect(describeBrowserStep({ action: 'wait', text: 'Готово' })).toBe('ждём «Готово»');
    expect(describeBrowserStep({ action: 'open', target: '#top' })).toBe('переход #top');
  });
});
