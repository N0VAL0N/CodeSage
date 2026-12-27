import { INSTITUTION_KINDS, type InstitutionKind } from "./catalog";

/**
 * Когда организация даёт право вести классы.
 *
 * Право создать класс — это активная лицензия организации (`org_licenses.kind`
 * из `INSTITUTION_CATALOG`) и не истёкший срок: личный тариф `users.plan` про
 * классы ничего не знает. Пользователь связан с лицензией через активационный
 * ключ (`activation_keys.usedByUserId`), поэтому «есть ли у него право» — вопрос
 * к одной строке лицензии, а не к списку ролей.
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
