import { describe, expect, it } from 'vitest';

import { budgetPlanFromDb, budgetPlanFromLicense } from '../plan';

describe('budgetPlanFromLicense', () => {
  it('вузовские планы дают pro', () => {
    expect(budgetPlanFromLicense('student_pro')).toBe('pro');
    expect(budgetPlanFromLicense(' student_edu ')).toBe('pro');
    expect(budgetPlanFromLicense('PRO')).toBe('pro');
  });

  it('неизвестный план не повышает тариф', () => {
    expect(budgetPlanFromLicense('')).toBe('free');
    expect(budgetPlanFromLicense('trial')).toBe('free');
  });
});

describe('budgetPlanFromDb', () => {
  it('pro только явным значением', () => {
    expect(budgetPlanFromDb('pro')).toBe('pro');
    expect(budgetPlanFromDb('Pro')).toBe('free');
    expect(budgetPlanFromDb(null)).toBe('free');
    expect(budgetPlanFromDb(undefined)).toBe('free');
  });
});
