import { describe, expect, it } from 'vitest';

import {
  DEFAULT_TASK_DIFFICULTY,
  DEFAULT_TASK_LANGUAGE,
  TASK_DIFFICULTIES,
  TASK_LANGUAGES,
  buildTaskGenerationPrompt,
  defaultEntryFile,
  extractJsonObject,
  isTaskDifficulty,
  isTaskLanguage,
  taskDifficulty,
  taskLanguage,
} from '../task-generation';

describe('параметры генератора задач', () => {
  it('по умолчанию middle и TypeScript', () => {
    expect(DEFAULT_TASK_DIFFICULTY).toBe('middle');
    expect(DEFAULT_TASK_LANGUAGE).toBe('typescript');
    expect(defaultEntryFile('typescript')).toBe('src/task.ts');
    expect(defaultEntryFile('react')).toBe('src/task.tsx');
  });

  it('проверяет значения из тела запроса строго', () => {
    expect(isTaskDifficulty('junior')).toBe(true);
    expect(isTaskDifficulty('lead')).toBe(false);
    expect(isTaskLanguage('react')).toBe(true);
    expect(isTaskLanguage('vue')).toBe(false);
  });

  it('сложность задаёт число файлов и проверок', () => {
    expect(taskDifficulty('junior')).toMatchObject({ files: 1, tests: 2 });
    expect(taskDifficulty('middle')).toMatchObject({ files: 2, tests: 3 });
    expect(taskDifficulty('senior')).toMatchObject({ files: 3, tests: 5 });
    expect(TASK_DIFFICULTIES.map((item) => item.id)).toEqual(['junior', 'middle', 'senior']);
    expect(TASK_LANGUAGES.map((item) => item.id)).toEqual(['javascript', 'typescript', 'react']);
  });

  it('промпт называет сложность, стек, тему и лимиты', () => {
    const prompt = buildTaskGenerationPrompt('массивы', 'senior', 'javascript');

    expect(prompt).toContain('Senior');
    expect(prompt).toContain('JavaScript');
    expect(prompt).toContain('3 файл');
    expect(prompt).toContain('5 проверки');
    expect(prompt).toContain('массивы');
  });

  it('пустая тема заменяется темой по умолчанию', () => {
    expect(buildTaskGenerationPrompt('   ', 'junior', 'typescript')).toContain('Основы выбранного стека');
  });

  it('неизвестные id не ломают конфиг', () => {
    expect(taskLanguage('javascript').label).toBe('JavaScript');
    expect(taskDifficulty('senior').minutes).toBeGreaterThan(20);
  });

  it('вырезает JSON из markdown и пояснений вокруг объекта', () => {
    const answer = 'Вот задание:\n```json\n{"title":"Задача","files":[]}\n```';

    expect(extractJsonObject(answer)).toBe('{"title":"Задача","files":[]}');
  });

  it('не обрывает JSON на скобке внутри строки', () => {
    const answer = '{"description":"верни } и { как есть","ok":true}';

    expect(extractJsonObject(answer)).toBe(answer);
  });

  it('возвращает null для пустого или незакрытого ответа', () => {
    expect(extractJsonObject('   ')).toBeNull();
    expect(extractJsonObject('{"title":"без конца"')).toBeNull();
    expect(extractJsonObject('```json\n```')).toBeNull();
  });
});
