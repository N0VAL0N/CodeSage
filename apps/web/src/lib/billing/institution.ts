import type { BudgetPlan } from "../core/agent/budget";
import { INSTITUTION_KINDS, type InstitutionKind } from "./catalog";

/**
 * Когда организация даёт право вести классы.
 *
 * Право создать класс даёт активная лицензия организации (`org_licenses.kind`
 * из `INSTITUTION_CATALOG`) с не истёкшим сроком **или** личный тариф
 * «Тестировщик» (`users.plan = 'tester'`): он выдаётся только токеном из
 * `CODESAGE_TESTER_TOKENS` и открывает преподавательские сценарии, включая
 * классы. Остальные личные тарифы (Free/Standard/Pro/Team) классы не создают —
 * им нужна лицензия.
 *
 * Право даёт **владение** лицензией (`org_licenses.ownerUserId`), которое
 * появляется при погашении ключа лицензии в профиле (`activateLicenseClaim`).
 * Личный ключ ученика (`activation_keys`) привязывает к месту и к классу, а не
 * к преподаванию, — поэтому «есть ли право» это вопрос к одной строке лицензии
 * и к полю `users.plan`, а не к списку ролей или активированных ключей.
 *
 * Модуль чистый (без БД и `next/*`): его используют и сервер, и тесты.
 */

/** Виды лицензий, которые открывают создание классов. */
export const CLASS_CREATOR_KINDS: readonly InstitutionKind[] = INSTITUTION_KINDS;

export function isClassCreatorKind(value: unknown): value is InstitutionKind {
  return typeof value === "string" && (CLASS_CREATOR_KINDS as readonly string[]).includes(value);
}

/** Лицензия активна: вид даёт право вести классы и срок ещё не вышел. */
export function isActiveClassLicense(
  license: { kind: string | null; validUntil: Date | string | null },
  now: Date = new Date(),
): boolean {
  if (!isClassCreatorKind(license.kind)) return false;
  if (!license.validUntil) return false;

  const until = license.validUntil instanceof Date ? license.validUntil : new Date(license.validUntil);
  return Number.isFinite(until.getTime()) && until.getTime() > now.getTime();
}

/** Личные тарифы, которым классы доступны без лицензии организации. */
const CLASS_CREATOR_PLANS: readonly BudgetPlan[] = ["tester", "unlimited"];

/**
 * Итоговое право создать класс: активная лицензия организации или тариф
 * «Тестировщик» (внутренний безлимит — тот же уровень доступа).
 */
export function canCreateClasses(plan: BudgetPlan, hasActiveLicense: boolean): boolean {
  return hasActiveLicense || CLASS_CREATOR_PLANS.includes(plan);
}

/**
 * Свободная лицензия для «Тестировщика» и безлимита.
 *
 * Эти два тарифа — внутренние (токен из env / allowlist), поэтому покупка им не
 * нужна: при первом заходе в ключи класса сервер заводит владельцу собственную
 * лицензию вида «Преподаватель». Мест и срока «на всё» — это полигон, а не
 * продажа. Ученикам из такой лицензии приходит `pro` (тариф мест), а не
 * «Тестировщик»: иначе флаг утекал бы любому, кто ввёл печатный ключ.
 */
export const FREE_LICENSE_SEATS = 1000;
export const FREE_LICENSE_MONTHS = 120;
export const FREE_LICENSE_PLAN = "pro";

export interface FreeLicenseTemplate {
  kind: InstitutionKind;
  plan: string;
  seats: number;
  months: number;
}

/** Шаблон лицензии для тарифа без покупки; `null` — тарифу нужна настоящая лицензия. */
export function freeLicenseTemplate(plan: BudgetPlan): FreeLicenseTemplate | null {
  if (!canCreateClasses(plan, false)) return null;

  return {
    kind: "teacher",
    plan: FREE_LICENSE_PLAN,
    seats: FREE_LICENSE_SEATS,
    months: FREE_LICENSE_MONTHS,
  };
}
