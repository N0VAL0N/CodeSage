import type { BudgetPlan } from '../core/agent/budget';

/**
 * Тариф и квота — разные вещи, поэтому и таблица отдельная.
 *
 * `users.plan` — это `free` | `standard` | `pro` | `team`: столько знает
 * бюджет токенов. Лицензия организации приходит строкой из `org_licenses.plan`
 * (`student_pro`, `student_edu`, `pro`, `team` и старые алиасы), и её не должен
 * ломать мусор: неизвестное значение — `free`, а не «наверное pro».
 *
 * Standard — бывший Pro (690 ₽), Pro — новый верхний индивидуальный тариф
 * (1990 ₽), Team — бывший Generator (6990 ₽, 5 человек). Старые ключи
 * `generator` / `student_generator` / `pro_plus` продолжают работать и дают Team.
 */

const STANDARD_ALIASES = new Set(['standard', 'student_pro', 'student_edu']);
const TEAM_ALIASES = new Set(['team', 'generator', 'student_generator', 'pro_plus']);

export function budgetPlanFromLicense(plan: string): BudgetPlan {
  const normalized = plan.trim().toLowerCase();

  if (TEAM_ALIASES.has(normalized)) return 'team';
  if (normalized === 'pro') return 'pro';
  if (STANDARD_ALIASES.has(normalized)) return 'standard';

  return 'free';
}

/** Значение из БД → тариф. Строгая проверка: только известные значения. */
export function budgetPlanFromDb(value: unknown): BudgetPlan {
  if (value === 'team' || value === 'generator') return 'team';
  if (value === 'pro') return 'pro';
  if (value === 'standard') return 'standard';
  return 'free';
}

/** Личная генерация задач включена в Pro и Team; преподаватель в классе не ограничен. */
export function canGenerateTasks(plan: BudgetPlan): boolean {
  return plan === 'pro' || plan === 'team';
}

/** Подпись тарифа для интерфейса и писем. */
export function planLabel(plan: BudgetPlan): string {
  if (plan === 'team') return 'Team';
  if (plan === 'pro') return 'Pro';
  if (plan === 'standard') return 'Standard';
  return 'Free';
}
