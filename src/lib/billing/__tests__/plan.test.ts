import { describe, expect, it } from 'vitest';

import { budgetPlanFromDb, budgetPlanFromLicense, canGenerateTasks } from '../plan';

describe('budgetPlanFromLicense', () => {
  it('вузовские планы дают pro', () => {
    expect(budgetPlanFromLicense('student_pro')).toBe('pro');
    expect(budgetPlanFromLicense(' student_edu ')).toBe('pro');
    expect(budgetPlanFromLicense('PRO')).toBe('pro');
  });

  it('ключ Generator даёт тариф генератора', () => {
    expect(budgetPlanFromLicense('generator')).toBe('generator');
    expect(budgetPlanFromLicense(' student_generator ')).toBe('generator');
    expect(budgetPlanFromLicense('PRO_PLUS')).toBe('generator');
  });

  it('неизвестный план не повышает тариф', () => {
    expect(budgetPlanFromLicense('')).toBe('free');
    expect(budgetPlanFromLicense('trial')).toBe('free');
  });
});

describe('budgetPlanFromDb', () => {
  it('распознаёт pro и generator только явными значениями', () => {
    expect(budgetPlanFromDb('pro')).toBe('pro');
    expect(budgetPlanFromDb('generator')).toBe('generator');
    expect(budgetPlanFromDb('Pro')).toBe('free');
    expect(budgetPlanFromDb('Generator')).toBe('free');
    expect(budgetPlanFromDb(null)).toBe('free');
    expect(budgetPlanFromDb(undefined)).toBe('free');
  });
});

describe('canGenerateTasks', () => {
  it('личная генерация только у Generator', () => {
    expect(canGenerateTasks('generator')).toBe(true);
    expect(canGenerateTasks('pro')).toBe(false);
    expect(canGenerateTasks('free')).toBe(false);
  });
});
