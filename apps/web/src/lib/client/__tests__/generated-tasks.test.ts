import { describe, expect, it } from 'vitest';

import type { GeneratedLesson } from '@/lib/classes/task-generation';

import {
  generatedTaskToTask,
  loadGeneratedTask,
  saveGeneratedTask,
} from '../generated-tasks';

const lesson: GeneratedLesson = {
  title: 'Сумма заказов',
  description: 'Функция должна складывать суммы заказов.',
  code: 'export const total = (items: number[]) => items.reduce((a, b) => a + b, 0);',
  tests: 'expect(total([1, 2])).toBe(3)',
  testCases: [{ name: 'складывает', code: 'expect(total([1, 2])).toBe(3)' }],
  files: [
    {
      path: 'src/task.ts',
      content: 'export const total = (items: number[]) => items.reduce((a, b) => a + b, 0);',
    },
  ],
  entryFile: 'src/task.ts',
  difficulty: 'middle',
  language: 'typescript',
};

describe('сгенерированные задачи на устройстве', () => {
  it('сохраняет и загружает задачу по id', () => {
    const id = saveGeneratedTask(lesson);
    const record = loadGeneratedTask(id);

    expect(record).not.toBeNull();
    expect(record).toMatchObject({
      id,
      title: 'Сумма заказов',
      difficulty: 'middle',
      language: 'typescript',
      entryFile: 'src/task.ts',
    });
    expect(record?.testCases).toHaveLength(1);
  });

  it('не находит чужой id', () => {
    expect(loadGeneratedTask('missing-task-id')).toBeNull();
  });

  it('преобразует запись в задачу песочницы', () => {
    const id = saveGeneratedTask(lesson);
    const record = loadGeneratedTask(id);
    expect(record).not.toBeNull();

    const task = generatedTaskToTask(record!);

    expect(task.entryFile).toBe('src/task.ts');
    expect(task.files[0]).toMatchObject({ path: 'src/task.ts', language: 'typescript' });
    expect(task.generatedTests).toEqual(lesson.testCases);
    expect(task.minutes).toBe(25);
  });
});
