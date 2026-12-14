import { describe, expect, it } from 'vitest';

import {
  FREE_ATTEMPTS,
  MAX_HINT_LEVEL,
  MAX_STUDENT_CODE_CHARS,
  buildStudentDynamicPrompt,
  hintLabelFor,
  hintLevelForAttempts,
} from '../tutor-logic';

const CODE = 'function handleClick() {\n  setCount(count + 1);\n}';

describe('уровни подсказок', () => {
  it('растёт с попытками и упирается в максимум', () => {
    expect(hintLevelForAttempts(0)).toBe(0);
    expect(hintLevelForAttempts(1)).toBe(1);
    expect(hintLevelForAttempts(3)).toBe(3);
    expect(hintLevelForAttempts(MAX_HINT_LEVEL + 4)).toBe(MAX_HINT_LEVEL);
  });

  it('даёт человекочитаемое название уровня', () => {
    expect(hintLabelFor(0)).toBeNull();
    expect(hintLabelFor(1)).toBe('Общая проблема');
    expect(hintLabelFor(2)).toBe('Локализация');
    expect(hintLabelFor(5)).toBe('Готовое решение');
  });

  it('на первой попытке не показывает решение', () => {
    const prompt = buildStudentDynamicPrompt(CODE, 1);

    expect(prompt).toContain('Уровень подсказки: 1');
    expect(prompt).not.toContain('REPLACE');
  });

  it('на третьей попытке подсказка конкретнее, чем на первой', () => {
    const first = buildStudentDynamicPrompt(CODE, 1);
    const third = buildStudentDynamicPrompt(CODE, 3);

    expect(first).not.toBe(third);
    expect(third).toContain('Уровень подсказки: 3');
    expect(third).toContain('файл');
    expect(third).toContain('ГОТОВЫЙ КОД ТЕКСТОМ');
    expect(third).toContain('markdown-блоке');
    expect(third).not.toContain('РЕПЛЕЙС');
  });

  it('с третьей попытки разрешает готовый код текстом, а не SEARCH/REPLACE', () => {
    for (const attempts of [3, 4, 5]) {
      const prompt = buildStudentDynamicPrompt(CODE, attempts);
      expect(prompt).toContain('markdown-блоке');
      expect(prompt).not.toContain('>>>>>>> REPLACE');
      expect(prompt).not.toContain('<<<<<<< SEARCH');
    }
  });
});

describe('смена формулировки после лимита попыток', () => {
  it('включает блок «попытки кончаются» и соседний шаг', () => {
    const prompt = buildStudentDynamicPrompt(CODE, FREE_ATTEMPTS + 1, undefined, {
      nextStepTitle: 'Поймай гонку',
    });

    expect(prompt).toContain('ПОПЫТКИ КОНЧАЮТСЯ');
    expect(prompt).toContain('Поймай гонку');
  });

  it('до лимита блока про соседний шаг нет', () => {
    const prompt = buildStudentDynamicPrompt(CODE, FREE_ATTEMPTS);
    expect(prompt).not.toContain('ПОПЫТКИ КОНЧАЮТСЯ');
  });
});

describe('код студента в промпте', () => {
  it('передаёт ошибку и обрезает слишком длинный файл', () => {
    const long = 'x'.repeat(MAX_STUDENT_CODE_CHARS + 500);
    const prompt = buildStudentDynamicPrompt(long, 2, 'TypeError: count is not defined');

    expect(prompt).toContain('TypeError: count is not defined');
    expect(prompt).toContain('код обрезан');
    // Проверяем именно обрезку, а не длину промпта: служебный текст растёт отдельно.
    expect(prompt).not.toContain('x'.repeat(MAX_STUDENT_CODE_CHARS + 1));
    expect(prompt.match(/x+/)?.[0].length).toBe(MAX_STUDENT_CODE_CHARS);
  });

  it('без кода не добавляет пустой блок', () => {
    const prompt = buildStudentDynamicPrompt('   ', 1);
    expect(prompt).not.toContain('ТЕКУЩИЙ КОД СТУДЕНТА');
  });
});
