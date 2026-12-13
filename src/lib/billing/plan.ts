import type { BudgetPlan } from '../core/agent/budget';

/**
 * Тариф и квота — разные вещи, поэтому и таблица отдельная.
 *
 * `users.plan` — это `free` | `pro` | `generator`: столько знает бюджет токенов.
 * Лицензия организации приходит строкой из `org_licenses.plan` (`student_pro`,
 * `student_edu`, `generator`), и её не должен ломать мусор: неизвестное
 * значение — `free`, а не «наверное pro».
 */

const GENERATOR_ALIASES = new Set(['generator', 'student_generator', 'pro_plus']);

export function budgetPlanFromLicense(plan: string): BudgetPlan {
  const normalized = plan.trim().toLowerCase();

  if (GENERATOR_ALIASES.has(normalized)) return 'generator';
  if (normalized === 'student_pro' || normalized === 'student_edu' || normalized === 'pro') {
    return 'pro';
  }

  return 'free';
}

/** Значение из БД → тариф. Строгая проверка: только известные значения. */
export function budgetPlanFromDb(value: unknown): BudgetPlan {
  if (value === 'pro') return 'pro';
  if (value === 'generator') return 'generator';
  return 'free';
}

/** Личная генерация задач — только на тарифе Generator. */
export function canGenerateTasks(plan: BudgetPlan): boolean {
  return plan === 'generator';
}

/** Подпись тарифа для интерфейса и писем. */
export function planLabel(plan: BudgetPlan): string {
  if (plan === 'pro') return 'Pro';
  if (plan === 'generator') return 'Generator';
  return 'Free';
}
