import type { BudgetPlan } from '../core/agent/budget';

/**
 * Тариф и квота — разные вещи, поэтому и таблица отдельная.
 *
 * `users.plan` — это `free` | `standard` | `pro` | `team` | `tester`: столько
 * знает бюджет токенов. Лицензия организации приходит строкой из
 * `org_licenses.plan` (`student_pro`, `student_edu`, `pro`, `team` и старые
 * алиасы), и её не должен ломать мусор: неизвестное значение — `free`, а не
 * «наверное pro».
 *
 * Standard — бывший Pro (690 ₽), Pro — новый верхний индивидуальный тариф
 * (1990 ₽), Team — бывший Generator (6990 ₽, 5 человек). Старые ключи
 * `generator` / `student_generator` / `pro_plus` продолжают работать и дают Team.
 * «Тестировщик» (`tester`) в каталоге не продаётся: его включает токен из env
 * `CODESAGE_TESTER_TOKENS`, введённый в профиле.
 */

const STANDARD_ALIASES = new Set(['standard', 'student_pro', 'student_edu']);
const TEAM_ALIASES = new Set(['team', 'generator', 'student_generator', 'pro_plus']);

export function budgetPlanFromLicense(plan: string): BudgetPlan {
  const normalized = plan.trim().toLowerCase();

  if (normalized === 'unlimited') return 'unlimited';
  if (normalized === 'tester') return 'tester';
  if (TEAM_ALIASES.has(normalized)) return 'team';
  if (normalized === 'pro') return 'pro';
  if (STANDARD_ALIASES.has(normalized)) return 'standard';

  return 'free';
}

/** Значение из БД → тариф. Строгая проверка: только известные значения. */
export function budgetPlanFromDb(value: unknown): BudgetPlan {
  if (value === 'unlimited') return 'unlimited';
  if (value === 'tester') return 'tester';
  if (value === 'team' || value === 'generator') return 'team';
  if (value === 'pro') return 'pro';
  if (value === 'standard') return 'standard';
  return 'free';
}

/**
 * Внутренний безлимит по env `CODESAGE_UNLIMITED_USERS`: список id или почт
 * через запятую. Сравнение без регистра и пробелов; пустой список ничего не
 * меняет. Это серверная настройка, клиент её не видит и не может подделать.
 */
export function isUnlimitedIdentity(
  identity: { id?: string | null; email?: string | null },
  allowlist: string | null | undefined,
): boolean {
  const entries = (allowlist ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (entries.length === 0) return false;

  const id = identity.id?.trim().toLowerCase();
  const email = identity.email?.trim().toLowerCase();
  return Boolean((id && entries.includes(id)) || (email && entries.includes(email)));
}

/** Личная генерация задач включена в Pro, Team, «Тестировщик» и безлимит. */
export function canGenerateTasks(plan: BudgetPlan): boolean {
  return plan === 'pro' || plan === 'team' || plan === 'tester' || plan === 'unlimited';
}

/** Подпись тарифа для интерфейса и писем. */
export function planLabel(plan: BudgetPlan): string {
  if (plan === 'unlimited') return 'Безлимит';
  if (plan === 'tester') return 'Тестировщик';
  if (plan === 'team') return 'Team';
  if (plan === 'pro') return 'Pro';
  if (plan === 'standard') return 'Standard';
  return 'Free';
}
