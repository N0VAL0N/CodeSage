import { describe, expect, it } from 'vitest';

import {
  MAX_GENERATED_STEPS,
  MAX_SUBSTEPS,
  PLAN_SYSTEM_PROMPT,
  parsePlanStepsContent,
} from '../plan-generator';

function step(index: number) {
  return {
    seq: index,
    title: `Результат ${index}`,
    type: 'refactor',
    instruction: `Сделай результат ${index} одной итерацией.`,
    substeps: ['Прочитай src/App.tsx', `Внеси правку ${index}`],
  };
}

describe('планировщик агента', () => {
  it('строит общий план с микро-частями, без фейков и с разрешёнными ценами', () => {
    expect(PLAN_SYSTEM_PROMPT).toContain('общий план от результата и разбить каждый этап на микро-части');
    expect(PLAN_SYSTEM_PROMPT).toContain('Внутри каждого этапа дай substeps');
    expect(PLAN_SYSTEM_PROMPT).toContain('План → действие в том же ответе');
    expect(PLAN_SYSTEM_PROMPT).toContain('визуально богатым');
    expect(PLAN_SYSTEM_PROMPT).toContain('дизайн-токены и стили');
    expect(PLAN_SYSTEM_PROMPT).toContain('Не выдумывай факты, метрики');
    expect(PLAN_SYSTEM_PROMPT).toContain('Цены тарифов — контент продукта, разрешены.');
    expect(PLAN_SYSTEM_PROMPT).toContain(`Максимум ${MAX_GENERATED_STEPS} этапа`);
    expect(PLAN_SYSTEM_PROMPT).toContain(`до ${MAX_SUBSTEPS} микро-шагов`);
  });

  it('ставит публикацию первым этапом для бота, мини-приложения и сайта', () => {
    expect(PLAN_SYSTEM_PROMPT).toContain('первым этапом ставь публикацию');
    expect(PLAN_SYSTEM_PROMPT).toContain('github_create_repo');
    expect(PLAN_SYSTEM_PROMPT).toContain('github_enable_pages');
    expect(PLAN_SYSTEM_PROMPT).toContain('ссылка на страницу отдаёт 404');
  });

  it('обрезает план до трёх этапов даже если модель вернула больше', () => {
    const raw = JSON.stringify(Array.from({ length: 8 }, (_, index) => step(index + 1)));

    const steps = parsePlanStepsContent(raw);

    expect(MAX_GENERATED_STEPS).toBe(3);
    expect(steps).toHaveLength(MAX_GENERATED_STEPS);
    expect(steps.map((item) => item.seq)).toEqual([1, 2, 3]);
    expect(steps[0].substeps).toEqual(['Прочитай src/App.tsx', 'Внеси правку 1']);
  });

  it('чистит микро-план: пустые строки отбрасываются, лишние обрезаются', () => {
    const raw = JSON.stringify([
      {
        title: 'Результат',
        type: 'refactor',
        instruction: 'Сделай результат.',
        substeps: ['  ', 'Прочитай файл', '', ...Array.from({ length: 8 }, (_, i) => `Шаг ${i}`)],
      },
    ]);

    const steps = parsePlanStepsContent(raw);

    expect(steps[0].substeps).toHaveLength(MAX_SUBSTEPS);
    expect(steps[0].substeps[0]).toBe('Прочитай файл');
  });

  it('разбирает JSON в markdown-обёртке и отбрасывает пустые шаги', () => {
    const raw = [
      'Вот план:',
      '```json',
      JSON.stringify([
        { title: 'Готовый лендинг', type: 'refactor', instruction: 'Сверстай две страницы.', substeps: ['Создай src/App.tsx'] },
        { title: '', instruction: 'мусор' },
        { title: 'Проверка', type: 'unknown', instruction: 'Собери предпросмотр.' },
      ]),
      '```',
    ].join('\n');

    const steps = parsePlanStepsContent(raw);

    expect(steps).toHaveLength(2);
    expect(steps[0]).toMatchObject({
      seq: 1,
      title: 'Готовый лендинг',
      type: 'refactor',
      substeps: ['Создай src/App.tsx'],
    });
    expect(steps[1]).toMatchObject({ seq: 2, title: 'Проверка', type: 'read', substeps: [] });
  });

  it('падает понятной ошибкой на пустом ответе', () => {
    expect(() => parsePlanStepsContent('   ')).toThrow('пустой ответ');
    expect(() => parsePlanStepsContent('[]')).toThrow('без title/instruction');
  });
});
