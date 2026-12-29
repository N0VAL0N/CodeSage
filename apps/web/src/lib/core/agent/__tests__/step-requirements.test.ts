import { describe, expect, it } from 'vitest';

import {
  missingStepTools,
  requiredToolsForStep,
  stepNeedsProductiveWork,
} from '../step-requirements';
import type { AgentPlanStepContext } from '../reminders';

function step(overrides: Partial<AgentPlanStepContext> = {}): AgentPlanStepContext {
  return {
    seq: 1,
    total: 1,
    title: 'Опубликовать бота',
    instruction: 'Выложи проект в GitHub.',
    type: 'read',
    substeps: ['github_create_repo', 'github_push'],
    ...overrides,
  };
}

describe('requiredToolsForStep', () => {
  it('берёт имена инструментов из микро-плана и инструкции', () => {
    expect(requiredToolsForStep(step())).toEqual(['github_create_repo', 'github_push']);
    expect(
      requiredToolsForStep(
        step({ substeps: ['Прочитай src/App.tsx'], instruction: 'Сделай файл через create_file' }),
      ),
    ).toEqual(['create_file']);
  });

  it('обычные слова «создай» и «прочитай» требованием не считаются', () => {
    expect(
      requiredToolsForStep(step({ substeps: ['Прочитай src/App.tsx', 'Создай src/New.tsx'] })),
    ).toEqual([]);
    expect(requiredToolsForStep(undefined)).toEqual([]);
  });

  it('секрет и снимок DOM обязательными не считаются', () => {
    expect(
      requiredToolsForStep(step({ substeps: ['github_set_secret', 'browser_snapshot'] })),
    ).toEqual([]);
  });
});

describe('missingStepTools', () => {
  it('успешный вызов закрывает требование', () => {
    expect(missingStepTools(step(), new Set(['github_create_repo']))).toEqual(['github_push']);
    expect(
      missingStepTools(step(), new Set(['github_create_repo', 'github_push'])),
    ).toEqual([]);
  });

  it('правка файла патчем закрывает требование про файлы, но не про GitHub', () => {
    const fileStep = step({ substeps: ['create_file src/New.tsx'] });
    expect(missingStepTools(fileStep, new Set(), { filePatched: true })).toEqual([]);
    expect(missingStepTools(step(), new Set(), { filePatched: true })).toEqual([
      'github_create_repo',
      'github_push',
    ]);
  });
});

describe('stepNeedsProductiveWork', () => {
  it('этапы debug/refactor требуют правки', () => {
    expect(stepNeedsProductiveWork(step({ type: 'debug' }))).toBe(true);
    expect(stepNeedsProductiveWork(step({ type: 'refactor' }))).toBe(true);
  });

  it('шаг с публикацией продуктивен даже с типом read', () => {
    expect(stepNeedsProductiveWork(step({ substeps: ['github_push'] }))).toBe(true);
  });

  it('чтение и снимок DOM продуктивным действием не считаются', () => {
    expect(
      stepNeedsProductiveWork(step({ substeps: ['read_file src/App.tsx', 'browser_snapshot'] })),
    ).toBe(false);
    expect(stepNeedsProductiveWork(undefined)).toBe(false);
  });
});
