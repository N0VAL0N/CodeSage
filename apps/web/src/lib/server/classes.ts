import { randomInt } from 'node:crypto';

import { and, count, desc, eq, inArray } from 'drizzle-orm';

import { getDb } from '@/db';
import { activationKeys, classMembers, classes, orgLicenses, users } from '@/db/schema';
import {
  generateInviteCode,
  normalizeInviteCode,
  validateClassName,
  validateClassDescription,
  validateKeyLabel,
  type ClassRole,
} from '@/lib/classes/logic';
import { canCreateClasses, isActiveClassLicense } from '@/lib/billing/institution';
import { generateKeyCode } from '@/lib/billing/key-code';
import type { BudgetPlan } from '@/lib/core/agent/budget';
import { isUniqueViolation } from '@/lib/server/api-errors';
import { ensureOwnedLicense, type OwnedLicenseSummary } from '@/lib/server/licenses';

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

export type ClassErrorCode =
  | 'invalid'
  | 'not_found'
  | 'already_member'
  | 'code_conflict'
  | 'license_required'
  | 'no_seats';

/**
 * Право вести классы: активная лицензия организации **или** тариф
 * «Тестировщик».
 *
 * Право даёт владение лицензией (`org_licenses.ownerUserId`) — оно появляется
 * после погашения ключа лицензии в профиле («купил → ввёл ключ → могут быть
 * классы»). Личные ключи учеников (`activation_keys`) права вести классы не
 * дают: они привязывают ученика к месту и к классу, а не к преподаванию.
 * Тариф «Тестировщик» (`users.plan`) открывает классы без лицензии, но ключи
 * учеников всё равно выдаются из мест лицензии.
 */
export async function hasClassLicense(userId: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .select({ kind: orgLicenses.kind, validUntil: orgLicenses.validUntil })
    .from(orgLicenses)
    .where(eq(orgLicenses.ownerUserId, userId));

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

// ==========================================
// Личные ключи учеников внутри класса
// ==========================================

export interface ClassKeySummary {
  id: string;
  /** Имя, которое видит преподаватель (подпись ключа). */
  name: string | null;
  code: string;
  used: boolean;
  /** Кто активировал ключ; `null` — ключ ещё свободен. */
  usedBy: { name: string | null; email: string } | null;
  usedAt: string | null;
  createdAt: string;
}

export interface ClassKeysView {
  keys: ClassKeySummary[];
  /** Активная лицензия владельца: из неё берутся места. `null` — мест нет. */
  license: OwnedLicenseSummary | null;
}

/**
 * Список личных ключей класса. Видит только преподаватель этого класса:
 * студенту чужой класс неотличим от несуществующего (404, а не 403).
 */
export async function listClassKeys(userId: string, classId: string): Promise<ClassKeysView> {
  const role = await getClassRole(userId, classId);
  if (role !== 'teacher') throw new ClassError('not_found', 'Класс не найден.');

  const db = getDb();
  const rows = await db
    .select({
      id: activationKeys.id,
      label: activationKeys.label,
      code: activationKeys.keyCode,
      isUsed: activationKeys.isUsed,
      usedAt: activationKeys.usedAt,
      createdAt: activationKeys.createdAt,
      userName: users.name,
      userEmail: users.email,
    })
    .from(activationKeys)
    .leftJoin(users, eq(activationKeys.usedByUserId, users.id))
    .where(eq(activationKeys.classId, classId))
    .orderBy(desc(activationKeys.createdAt));

  return {
    keys: rows.map((row) => ({
      id: row.id,
      name: row.label,
      code: row.code,
      used: row.isUsed,
      usedBy:
        row.isUsed && row.userEmail
          ? { name: row.userName, email: row.userEmail }
          : null,
      usedAt: row.usedAt ? row.usedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    })),
    license: await ensureOwnedLicense(userId),
  };
}

/**
 * Личный ключ ученика: «Имя» + «Ключ».
 *
 * Преподаватель печатает ключ в своём классе, отдаёт пару ученику, ученик вводит
 * ключ в профиле — и получает тариф лицензии вместе с записью в этот класс.
 * Место занимается в момент выдачи ключа (`licenses.ts` считает свободные места
 * по выданным ключам), поэтому бесконечно печатать ключи нельзя: сверх лицензии
 * будет `no_seats`.
 *
 * Код генерируется на сервере: клиент не выбирает ни код, ни лицензию, ни класс —
 * только имя. Три попытки на коллизию — как у кода приглашения. Лицензию даёт
 * `ensureOwnedLicense`: у «Тестировщика» и безлимита она заводится сама, поэтому
 * флаг из env ничего не блокирует.
 */
export async function createClassKey(
  user: { id: string; plan: BudgetPlan },
  classId: string,
  rawName: string,
): Promise<{ key: ClassKeySummary; license: OwnedLicenseSummary }> {
  const role = await getClassRole(user.id, classId);
  if (role !== 'teacher') throw new ClassError('not_found', 'Класс не найден.');

  const name = validateKeyLabel(rawName);
  if (!name.ok) throw new ClassError('invalid', name.error);

  if (!canCreateClasses(user.plan, await hasClassLicense(user.id))) {
    throw new ClassError(
      'license_required',
      'Личные ключи выдаются из лицензии организации: активируйте ключ лицензии в профиле.',
    );
  }

  const license = await ensureOwnedLicense(user.id);
  if (!license) {
    throw new ClassError(
      'license_required',
      'Нет активной лицензии с местами: без неё ключ ученика выдать не из чего.',
    );
  }
  if (license.seatsLeft <= 0) {
    throw new ClassError(
      'no_seats',
      `Свободных мест не осталось: в лицензии ${license.seats} мест, все ключи уже выданы.`,
    );
  }

  const db = getDb();
  let created: { id: string; keyCode: string; createdAt: Date } | null = null;

  for (let attempt = 0; attempt < 3 && !created; attempt += 1) {
    const keyCode = generateKeyCode((max) => randomInt(max));

    try {
      const [row] = await db
        .insert(activationKeys)
        .values({ licenseId: license.id, classId, label: name.value, keyCode })
        .returning({ id: activationKeys.id, keyCode: activationKeys.keyCode, createdAt: activationKeys.createdAt });

      if (row) created = row;
    } catch (error: unknown) {
      if (!isUniqueViolation(error)) throw error;
    }
  }

  if (!created) {
    throw new ClassError('code_conflict', 'Не удалось подобрать код ключа: попробуйте ещё раз.');
  }

  return {
    key: {
      id: created.id,
      name: name.value,
      code: created.keyCode,
      used: false,
      usedBy: null,
      usedAt: null,
      createdAt: created.createdAt.toISOString(),
    },
    license: {
      ...license,
      issuedKeys: license.issuedKeys + 1,
      seatsLeft: Math.max(0, license.seatsLeft - 1),
    },
  };
}
