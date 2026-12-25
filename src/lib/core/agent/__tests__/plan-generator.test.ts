import { describe, expect, it } from 'vitest';

import {
  MAX_GENERATED_STEPS,
  PLAN_SYSTEM_PROMPT,
  parsePlanStepsContent,
} from '../plan-generator';

function step(index: number) {
  return {
    seq: index,
    title: `Результат ${index}`,
    type: 'refactor',
    instruction: `Сделай результат ${index} одной итерацией.`,
  };
}

describe('планировщик агента', () => {
  it('строит план от результата: один этап — одна итерация, без фейков', () => {
    expect(PLAN_SYSTEM_PROMPT).toContain('от результата, а не от действий');
    expect(PLAN_SYSTEM_PROMPT).toContain('Один этап = одна законченная итерация');
    expect(PLAN_SYSTEM_PROMPT).toContain('Не дроби задачу на файлы, коммиты, предпросмотр');
    expect(PLAN_SYSTEM_PROMPT).toContain('визуально богатым');
    expect(PLAN_SYSTEM_PROMPT).toContain('Не выдумывай факты, цифры, отзывы');
    expect(PLAN_SYSTEM_PROMPT).toContain(`Максимум ${MAX_GENERATED_STEPS} этапа`);
  });

  it('обрезает план до трёх этапов даже если модель вернула больше', () => {
    const raw = JSON.stringify(Array.from({ length: 8 }, (_, index) => step(index + 1)));

    const steps = parsePlanStepsContent(raw);

    expect(MAX_GENERATED_STEPS).toBe(3);
    expect(steps).toHaveLength(MAX_GENERATED_STEPS);
    expect(steps.map((item) => item.seq)).toEqual([1, 2, 3]);
  });

  it('разбирает JSON в markdown-обёртке и отбрасывает пустые шаги', () => {
    const raw = [
      'Вот план:',
      '```json',
      JSON.stringify([
        { title: 'Готовый лендинг', type: 'refactor', instruction: 'Сверстай две страницы.' },
        { title: '', instruction: 'мусор' },
        { title: 'Проверка', type: 'unknown', instruction: 'Собери предпросмотр.' },
      ]),
      '```',
    ].join('\n');

    const steps = parsePlanStepsContent(raw);

    expect(steps).toHaveLength(2);
    expect(steps[0]).toMatchObject({ seq: 1, title: 'Готовый лендинг', type: 'refactor' });
    expect(steps[1]).toMatchObject({ seq: 2, title: 'Проверка', type: 'read' });
  });

  it('падает понятной ошибкой на пустом ответе', () => {
    expect(() => parsePlanStepsContent('   ')).toThrow('пустой ответ');
    expect(() => parsePlanStepsContent('[]')).toThrow('без title/instruction');
  });
});
