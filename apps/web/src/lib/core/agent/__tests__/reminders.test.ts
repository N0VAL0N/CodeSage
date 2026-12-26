import { describe, expect, it } from 'vitest';

import {
  buildActionReminder,
  buildFailureReminder,
  buildReadOnlyReminder,
  formatSubsteps,
  requiresProductiveAction,
  type AgentPlanStepContext,
} from '../reminders';

const step: AgentPlanStepContext = {
  id: 'step-1',
  seq: 1,
  total: 2,
  title: 'Собрать страницу',
  instruction: 'Сделай лендинг',
  substeps: ['Прочитай src/App.tsx', 'Создай src/styles.css'],
  type: 'refactor',
};

describe('reminders', () => {
  it('собирает микро-план и признак обязательной правки', () => {
    expect(formatSubsteps(step)).toBe('1) Прочитай src/App.tsx; 2) Создай src/styles.css');
    expect(formatSubsteps({ ...step, substeps: [] })).toBe('');
    expect(requiresProductiveAction(step)).toBe(true);
    expect(requiresProductiveAction({ ...step, type: 'read' })).toBe(false);
  });

  it('напоминания называют шаг, микро-план и append_file', () => {
    const action = buildActionReminder(step, false);
    expect(action).toContain('не вызвал ни одного инструмента');
    expect(action).toContain('Микро-план');
    expect(action).toContain('append_file');

    expect(buildActionReminder(step, true)).toContain('Сначала сделай, потом думай');
    expect(buildReadOnlyReminder(step)).toContain('ничего не изменил');
    expect(buildFailureReminder(step)).toContain('завершился ошибкой');
  });
});
