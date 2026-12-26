import { describe, expect, it } from 'vitest';

import {
  budgetPlanFromDb,
  budgetPlanFromLicense,
  canGenerateTasks,
  isUnlimitedIdentity,
  planLabel,
} from '../plan';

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

  it('внутренний безлимит распознаётся из ключа', () => {
    expect(budgetPlanFromLicense('unlimited')).toBe('unlimited');
    expect(budgetPlanFromDb('unlimited')).toBe('unlimited');
  });

  it('тариф тестировщика распознаётся из ключа и из БД', () => {
    expect(budgetPlanFromLicense('tester')).toBe('tester');
    expect(budgetPlanFromLicense(' TESTER ')).toBe('tester');
    expect(budgetPlanFromDb('tester')).toBe('tester');
    expect(budgetPlanFromDb('Tester')).toBe('free');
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
    expect(canGenerateTasks('tester')).toBe(true);
    expect(canGenerateTasks('unlimited')).toBe(true);
    expect(canGenerateTasks('standard')).toBe(false);
    expect(canGenerateTasks('free')).toBe(false);
  });
});

describe('planLabel', () => {
  it('подписывает «Тестировщика» и остальные тарифы', () => {
    expect(planLabel('tester')).toBe('Тестировщик');
    expect(planLabel('unlimited')).toBe('Безлимит');
    expect(planLabel('team')).toBe('Team');
    expect(planLabel('pro')).toBe('Pro');
    expect(planLabel('standard')).toBe('Standard');
    expect(planLabel('free')).toBe('Free');
  });
});

describe('isUnlimitedIdentity', () => {
  it('сравнивает id и почту без регистра и пробелов', () => {
    const list = ' user-1, Boss@Example.Ru ';

    expect(isUnlimitedIdentity({ id: 'user-1' }, list)).toBe(true);
    expect(isUnlimitedIdentity({ email: 'boss@example.ru' }, list)).toBe(true);
    expect(isUnlimitedIdentity({ id: 'user-2', email: 'other@example.ru' }, list)).toBe(false);
    expect(isUnlimitedIdentity({ id: 'user-1' }, '')).toBe(false);
    expect(isUnlimitedIdentity({ id: 'user-1' }, undefined)).toBe(false);
  });
});
