import { describe, expect, it } from 'vitest';

import {
  MAX_FOLLOW_UP_SUGGESTIONS,
  buildFollowUpSuggestions,
} from '../suggestions';

describe('buildFollowUpSuggestions', () => {
  it('для лендинга предлагает отзывы, таблицу и анимации кнопками', () => {
    const suggestions = buildFollowUpSuggestions({ request: 'Сделай лендинг для кофейни' });
    const labels = suggestions.map((item) => item.label);

    expect(labels).toEqual(['Добавить отзывы', 'Добавить таблицу', 'Добавить анимации']);
    expect(suggestions[0].prompt).toContain('отзыв');
  });

  it('не предлагает то, что уже есть в содержимом', () => {
    const suggestions = buildFollowUpSuggestions({
      request: 'Сделай страницу',
      contentSample: '<table>...</table> @keyframes fade {} Отзывы клиентов',
    });
    const labels = suggestions.map((item) => item.label);

    expect(labels).not.toContain('Добавить отзывы');
    expect(labels).not.toContain('Добавить таблицу');
    expect(labels).not.toContain('Добавить анимации');
    expect(labels.length).toBeLessThanOrEqual(MAX_FOLLOW_UP_SUGGESTIONS);
  });

  it('для кодовой задачи предлагает тесты и обработку ошибок', () => {
    const labels = buildFollowUpSuggestions({
      request: 'Почини функцию расчёта скидки',
    }).map((item) => item.label);

    expect(labels).toContain('Добавить тесты');
    expect(labels).toContain('Улучшить обработку ошибок');
  });
});
