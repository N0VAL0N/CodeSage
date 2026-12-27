import { randomInt } from 'node:crypto';

import { and, count, desc, eq, inArray } from 'drizzle-orm';

import { getDb } from '@/db';
import { activationKeys, classMembers, classes, orgLicenses } from '@/db/schema';
import { generateInviteCode, normalizeInviteCode, validateClassName, validateClassDescription, type ClassRole } from '@/lib/classes/logic';
import { canCreateClasses, isActiveClassLicense } from '@/lib/billing/institution';
import type { BudgetPlan } from '@/lib/core/agent/budget';
import { isUniqueViolation } from '@/lib/server/api-errors';

/**
 * Классы: чтение и запись в Postgres.
 *
 * `neon-http` не поддерживает интерактивные транзакции, поэтому «класс + его
 * владелец» — это две вставки. Если вторая упала, класс удаляется вручную
 * (компенсация): полупустой класс без владельца хуже, чем ошибка в ответе.
 */

export interface ClassSummary {
  id: string;
  name: string;
  description: string | null;
  inviteCode: string;
  role: ClassRole;
  members: number;
  joinedAt: string;
}

export type ClassErrorCode = 'invalid' | 'not_found' | 'already_member' | 'code_conflict' | 'license_required';

/**
 * Право вести классы: активная лицензия организации **или** тариф
 * «Тестировщик».
 *
 * Пользователь связан с лицензией через активационный ключ: ключ выдаётся на
 * лицензию (`activation_keys.licenseId`), при активации помнит, кто его ввёл.
 * Тариф «Тестировщик» (`users.plan`) открывает тот же сценарий без лицензии —
 * это единственный личный тариф с таким правом, остальным нужна организация.
 */
export async function hasClassLicense(userId: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .select({ kind: orgLicenses.kind, validUntil: orgLicenses.validUntil })
    .from(activationKeys)
    .innerJoin(orgLicenses, eq(activationKeys.licenseId, orgLicenses.id))
    .where(eq(activationKeys.usedByUserId, userId));

  return rows.some((license) => isActiveClassLicense(license));
}

/** Роль пользователя в конкретном классе: одна проверка для роутов и сервисов. */
export async function getClassRole(userId: string, classId: string): Promise<ClassRole | null> {
  const db = getDb();
  const [row] = await db
    .select({ role: classMembers.role })
    .from(classMembers)
    .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, userId)))
    .limit(1);

  return row?.role ?? null;
}


export class ClassError extends Error {
  readonly code: ClassErrorCode;

  constructor(code: ClassErrorCode, message: string) {
    super(message);
    this.name = 'ClassError';
    this.code = code;
  }
}

/** Кол-во участников по каждому классу: один запрос на список, а не N+1. */
async function countMembers(classIds: string[]): Promise<Map<string, number>> {
  if (classIds.length === 0) return new Map();

  const db = getDb();
  const rows = await db
    .select({ classId: classMembers.classId, members: count() })
    .from(classMembers)
    .where(inArray(classMembers.classId, classIds))
    .groupBy(classMembers.classId);

  return new Map(rows.map((row) => [row.classId, Number(row.members)]));
}

export async function listMyClasses(userId: string): Promise<ClassSummary[]> {
  const db = getDb();

  const rows = await db
    .select({
      id: classes.id,
      name: classes.name,
      description: classes.description,
      inviteCode: classes.inviteCode,
      role: classMembers.role,
      joinedAt: classMembers.joinedAt,
    })
    .from(classMembers)
    .innerJoin(classes, eq(classMembers.classId, classes.id))
    .where(eq(classMembers.userId, userId))
    .orderBy(desc(classMembers.joinedAt));

  if (rows.length === 0) return [];

  const members = await countMembers(rows.map((row) => row.id));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    inviteCode: row.inviteCode,
    role: row.role,
    members: members.get(row.id) ?? 1,
    joinedAt: row.joinedAt.toISOString(),
  }));
}

/** Один класс, доступный участнику. Чужой id неотличим от несуществующего. */
export async function getMyClass(userId: string, classId: string): Promise<ClassSummary> {
  const db = getDb();
  const [row] = await db
    .select({
      id: classes.id,
      name: classes.name,
      description: classes.description,
      inviteCode: classes.inviteCode,
      role: classMembers.role,
      joinedAt: classMembers.joinedAt,
    })
    .from(classMembers)
    .innerJoin(classes, eq(classMembers.classId, classes.id))
    .where(and(eq(classMembers.userId, userId), eq(classMembers.classId, classId)))
    .limit(1);

  if (!row) throw new ClassError('not_found', 'Класс не найден.');

  const members = await countMembers([row.id]);

  return {
    id: row.id,
    name: row.name,
    description: row.description,
    inviteCode: row.inviteCode,
    role: row.role,
    members: members.get(row.id) ?? 1,
    joinedAt: row.joinedAt.toISOString(),
  };
}

export async function createClass(
  user: { id: string; plan: BudgetPlan },
  input: { name: string; description?: string | null },
): Promise<ClassSummary> {
  const userId = user.id;
  const name = validateClassName(input.name);
  if (!name.ok) throw new ClassError('invalid', name.error);

  const description = validateClassDescription(input.description);
  if (!description.ok) throw new ClassError('invalid', description.error);

  // Вести классы может преподаватель с активной лицензией организации или
  // владелец тарифа «Тестировщик»: остальным — отказ до записи в БД.
  if (!canCreateClasses(user.plan, await hasClassLicense(userId))) {
    throw new ClassError(
      'license_required',
      'Создавать классы могут преподаватели с активной лицензией («Преподаватель», «ВУЗ» или «Компания») и владельцы тарифа «Тестировщик». Активируйте ключ в профиле.',
    );
  }

  const db = getDb();
  let created: { id: string; inviteCode: string } | null = null;

  // Код приглашения уникален в БД: три попытки хватает с колоссальным запасом,
  // но честнее ограничить, чем ловить бесконечный цикл на сломанном генераторе.
  for (let attempt = 0; attempt < 3 && !created; attempt += 1) {
    const inviteCode = generateInviteCode((max) => randomInt(max));

    try {
      const [row] = await db
        .insert(classes)
        .values({ name: name.value, description: description.value, inviteCode, ownerId: userId })
        .returning({ id: classes.id, inviteCode: classes.inviteCode });

      if (row) created = row;
    } catch (error: unknown) {
      if (!isUniqueViolation(error)) throw error;
    }
  }

  if (!created) {
    throw new ClassError('code_conflict', 'Не удалось подобрать код приглашения: попробуйте ещё раз.');
  }

  try {
    await db
      .insert(classMembers)
      .values({ classId: created.id, userId, role: 'teacher' })
      .onConflictDoNothing();
  } catch (error: unknown) {
    // Компенсация: класс без владельца никто не увидит и не удалит.
    await db
      .delete(classes)
      .where(eq(classes.id, created.id))
      .then(
        () => undefined,
        () => undefined,
      );
    throw error;
  }

  return {
    id: created.id,
    name: name.value,
    description: description.value,
    inviteCode: created.inviteCode,
    role: 'teacher',
    members: 1,
    joinedAt: new Date().toISOString(),
  };
}

export async function joinClass(userId: string, code: string): Promise<ClassSummary> {
  const normalized = normalizeInviteCode(code);
  if (normalized.length === 0) throw new ClassError('invalid', 'Введите код приглашения.');

  const db = getDb();
  const [found] = await db
    .select({
      id: classes.id,
      name: classes.name,
      description: classes.description,
      inviteCode: classes.inviteCode,
    })
    .from(classes)
    .where(eq(classes.inviteCode, normalized))
    .limit(1);

  if (!found) {
    throw new ClassError('not_found', 'Класс с таким кодом не найден. Проверьте код у преподавателя.');
  }

  const inserted = await db
    .insert(classMembers)
    .values({ classId: found.id, userId, role: 'student' })
    .onConflictDoNothing()
    .returning({ classId: classMembers.classId });

  if (inserted.length === 0) {
    throw new ClassError('already_member', 'Вы уже в этом классе.');
  }

  const members = await countMembers([found.id]);

  return {
    id: found.id,
    name: found.name,
    description: found.description,
    inviteCode: found.inviteCode,
    role: 'student',
    members: members.get(found.id) ?? 1,
    joinedAt: new Date().toISOString(),
  };
}
