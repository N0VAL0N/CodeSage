import type { BudgetPlan } from '../core/agent/budget';

/**
 * Тариф и квота — разные вещи, поэтому и таблица отдельная.
 *
 * `users.plan` — это `free` | `pro`: столько знает бюджет токенов. Лицензия
 * организации приходит строкой из `org_licenses.plan` (`student_pro`,
 * `student_edu`), и её не должен ломать мусор: неизвестное значение — `free`,
 * а не «наверное pro».
 */

export function budgetPlanFromLicense(plan: string): BudgetPlan {
  const normalized = plan.trim().toLowerCase();

  if (normalized === 'student_pro' || normalized === 'student_edu' || normalized === 'pro') {
    return 'pro';
  }

  return 'free';
}

/** Значение из БД → тариф квоты. Строгая проверка: `pro` только явным значением. */
export function budgetPlanFromDb(value: unknown): BudgetPlan {
  return value === 'pro' ? 'pro' : 'free';
}
