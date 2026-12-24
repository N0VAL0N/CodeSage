import { describe, expect, it } from 'vitest';

import { budgetPlanFromDb, budgetPlanFromLicense, canGenerateTasks } from '../plan';

describe('budgetPlanFromLicense', () => {
  it('вузовские планы дают Standard', () => {
    expect(budgetPlanFromLicense('student_pro')).toBe('standard');
    expect(budgetPlanFromLicense(' student_edu ')).toBe('standard');
    expect(budgetPlanFromLicense('standard')).toBe('standard');
  });

  it('pro даёт новый Pro, а старые generator-алиасы — Team', () => {
    expect(budgetPlanFromLicense('PRO')).toBe('pro');
    expect(budgetPlanFromLicense('generator')).toBe('team');
    expect(budgetPlanFromLicense(' student_generator ')).toBe('team');
    expect(budgetPlanFromLicense('PRO_PLUS')).toBe('team');
    expect(budgetPlanFromLicense('team')).toBe('team');
  });

  it('неизвестный план не повышает тариф', () => {
    expect(budgetPlanFromLicense('')).toBe('free');
    expect(budgetPlanFromLicense('trial')).toBe('free');
  });
});

describe('budgetPlanFromDb', () => {
  it('распознаёт новые тарифы и старый generator только явными значениями', () => {
    expect(budgetPlanFromDb('standard')).toBe('standard');
    expect(budgetPlanFromDb('pro')).toBe('pro');
    expect(budgetPlanFromDb('team')).toBe('team');
    expect(budgetPlanFromDb('generator')).toBe('team');
    expect(budgetPlanFromDb('Pro')).toBe('free');
    expect(budgetPlanFromDb('Generator')).toBe('free');
    expect(budgetPlanFromDb(null)).toBe('free');
    expect(budgetPlanFromDb(undefined)).toBe('free');
  });
});

describe('canGenerateTasks', () => {
  it('личная генерация включена в Pro и Team', () => {
    expect(canGenerateTasks('pro')).toBe(true);
    expect(canGenerateTasks('team')).toBe(true);
    expect(canGenerateTasks('standard')).toBe(false);
    expect(canGenerateTasks('free')).toBe(false);
  });
});
