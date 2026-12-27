import { and, eq, sql } from "drizzle-orm";

import { getDb } from "@/db";
import { activationKeys, classMembers, classes, licenseKeys, orgLicenses, organizations, users } from "@/db/schema";
import { institutionKind, institutionTariff } from "@/lib/billing/catalog";
import { normalizeActivationCode } from "@/lib/billing/key-code";
import { budgetPlanFromLicense } from "@/lib/billing/plan";
import type { BudgetPlan } from "@/lib/core/agent/budget";

/** Машинные коды ошибок: роут маппит их в HTTP-статусы, UI — в тексты. */
export type LicenseErrorCode = "not_found" | "already_used" | "expired" | "no_seats";

export class LicenseError extends Error {
  readonly code: LicenseErrorCode;

  constructor(code: LicenseErrorCode, message: string) {
    super(message);
    this.name = "LicenseError";
    this.code = code;
  }
}

export interface ActivationResult {
  plan: string;
  validUntil: Date;
  seatsLeft: number;
  /** Тариф квоты, который выставился аккаунту (`users.plan`). */
  quotaPlan: BudgetPlan;
  /** Класс, в который записался ученик: личный ключ выдаётся преподавателем внутри класса. */
  classId?: string;
  className?: string;
}

/**
 * Активирует личный ключ ученика (место в лицензии).
 *
 * Проверяет: ключ существует, не использован, лицензия не истекла, есть места.
 * Ключ забирается условным `UPDATE ... WHERE is_used = false` — это атомарно,
 * поэтому два одновременных запроса не активируют один код дважды. Если ключ
 * выдан внутри класса (`classId`), ученик сразу попадает в этот класс — вводить
 * код приглашения вторым шагом не нужно.
 *
 * Почему не `db.transaction()`: драйвер `neon-http` интерактивные транзакции не
 * поддерживает (бросает на рантайме). Условный UPDATE даёт ту же защиту от
 * гонки, а счётчик мест обновляется следом: в худшем случае место «недоучтено»,
 * но выдать один ключ дважды невозможно.
 */
export async function activateLicenseKey(userId: string, keyCode: string): Promise<ActivationResult> {
  const db = getDb();
  const normalized = keyCode.trim().toUpperCase();

  if (!normalized) {
    throw new LicenseError("not_found", "Введите код активации.");
  }

  const keyRecord = await db.query.activationKeys.findFirst({
    where: eq(activationKeys.keyCode, normalized),
    with: { license: true },
  });

  if (!keyRecord) {
    throw new LicenseError("not_found", "Ключ не найден. Проверьте раскладку и дефисы.");
  }
  if (keyRecord.isUsed) {
    throw new LicenseError("already_used", "Этот ключ уже был активирован.");
  }

  const license = keyRecord.license;
  if (!license) {
    throw new LicenseError("not_found", "Ключ не привязан к лицензии организации.");
  }
  if (license.validUntil.getTime() <= Date.now()) {
    throw new LicenseError("expired", "Срок действия лицензии истёк.");
  }
  if (license.usedSeats >= license.totalSeats) {
    throw new LicenseError("no_seats", "Закончились свободные места в лицензии организации.");
  }

  const claimed = await db
    .update(activationKeys)
    .set({ isUsed: true, usedByUserId: userId, usedAt: new Date() })
    .where(and(eq(activationKeys.id, keyRecord.id), eq(activationKeys.isUsed, false)))
    .returning({ id: activationKeys.id });

  if (claimed.length === 0) {
    throw new LicenseError("already_used", "Этот ключ уже активирован другим запросом.");
  }

  const [updated] = await db
    .update(orgLicenses)
    .set({ usedSeats: sql`${orgLicenses.usedSeats} + 1` })
    .where(eq(orgLicenses.id, license.id))
    .returning({
      usedSeats: orgLicenses.usedSeats,
      totalSeats: orgLicenses.totalSeats,
      plan: orgLicenses.plan,
      validUntil: orgLicenses.validUntil,
    });

  if (!updated) {
    throw new LicenseError("not_found", "Лицензия не найдена в момент активации.");
  }

  // Ключ активирован — теперь тариф квоты берётся из аккаунта, а не из гостевого
  // значения. Отдельным запросом: `neon-http` не умеет транзакции, а неудачный
  // апдейт тарифа не должен «съедать» уже потраченный ключ — при ошибке человек
  // видит её и обращается в поддержку, ключ при этом не возвращается.
  const quotaPlan = budgetPlanFromLicense(updated.plan);
  await db.update(users).set({ plan: quotaPlan }).where(eq(users.id, userId));

  // Личный ключ из класса: ученик попадает в группу без отдельного кода приглашения.
  let classId: string | undefined;
  let className: string | undefined;
  if (keyRecord.classId) {
    await db
      .insert(classMembers)
      .values({ classId: keyRecord.classId, userId, role: "student" })
      .onConflictDoNothing();

    const [row] = await db
      .select({ name: classes.name })
      .from(classes)
      .where(eq(classes.id, keyRecord.classId))
      .limit(1);

    if (row) {
      classId = keyRecord.classId;
      className = row.name;
    }
  }

  return {
    plan: updated.plan,
    validUntil: updated.validUntil,
    seatsLeft: Math.max(0, updated.totalSeats - updated.usedSeats),
    quotaPlan,
    ...(classId ? { classId } : {}),
    ...(className ? { className } : {}),
  };
}

/** Результат погашения ключа лицензии: право вести классы и места для учеников. */
export interface LicenseClaimResult {
  /** Тариф мест из лицензии (`student_pro`, `pro`, `team`, …). */
  plan: string;
  quotaPlan: BudgetPlan;
  license: {
    id: string;
    kind: string;
    kindName: string;
    plan: string;
    seats: number;
    seatsLeft: number;
    validUntil: Date;
  };
}

/**
 * Погашает ключ лицензии: «купил → ввёл ключ → появилось право создавать классы».
 *
 * Ключ выдаётся после оплаты (`scripts/licenses-issue.ts`), а здесь превращается
 * в организацию и лицензию с владельцем — тем, кто ввёл код. Владение активной
 * лицензией и есть право вести классы (`hasClassLicense`), а места внутри неё
 * преподаватель раздаёт личными ключами учеников уже в своём классе.
 *
 * Порядок как у ключа места: сначала атомарно «забираем» ключ условным UPDATE,
 * затем создаём организацию, лицензию и поднимаем тариф. `neon-http` не умеет
 * транзакции, поэтому при падении на середине ключ уже погашен — человек видит
 * ошибку и пишет в поддержку; дважды лицензию по одному ключу не получить.
 */
export async function activateLicenseClaim(
  userId: string,
  keyCode: string,
  options: { ownerName?: string | null } = {},
): Promise<LicenseClaimResult> {
  const db = getDb();
  const normalized = normalizeActivationCode(keyCode);

  if (!normalized) {
    throw new LicenseError("not_found", "Введите код активации.");
  }

  const record = await db.query.licenseKeys.findFirst({
    where: eq(licenseKeys.keyCode, normalized),
  });

  if (!record) {
    throw new LicenseError("not_found", "Ключ лицензии не найден. Проверьте раскладку и дефисы.");
  }
  if (record.isUsed) {
    throw new LicenseError("already_used", "Этот ключ лицензии уже активирован.");
  }

  const kind = institutionKind(record.kind);
  if (!kind) {
    throw new LicenseError("not_found", "Ключ лицензии повреждён: неизвестный вид организации.");
  }

  const claimed = await db
    .update(licenseKeys)
    .set({ isUsed: true, usedByUserId: userId, usedAt: new Date() })
    .where(and(eq(licenseKeys.id, record.id), eq(licenseKeys.isUsed, false)))
    .returning({ id: licenseKeys.id });

  if (claimed.length === 0) {
    throw new LicenseError("already_used", "Этот ключ лицензии уже активирован другим запросом.");
  }

  const tariff = institutionTariff(kind);
  const ownerName = options.ownerName?.trim();
  const [org] = await db
    .insert(organizations)
    .values({ name: ownerName ? `${ownerName} · ${tariff.name}` : tariff.name })
    .returning({ id: organizations.id });

  if (!org) {
    throw new LicenseError("not_found", "Не удалось создать организацию для лицензии.");
  }

  const validUntil = new Date();
  validUntil.setMonth(validUntil.getMonth() + Math.max(1, record.months));

  const [license] = await db
    .insert(orgLicenses)
    .values({
      orgId: org.id,
      kind,
      plan: record.plan,
      ownerUserId: userId,
      totalSeats: record.seats,
      usedSeats: 0,
      validUntil,
    })
    .returning({ id: orgLicenses.id, totalSeats: orgLicenses.totalSeats });

  if (!license) {
    throw new LicenseError("not_found", "Лицензия не создана: попробуйте ещё раз.");
  }

  const quotaPlan = budgetPlanFromLicense(record.plan);
  await db.update(users).set({ plan: quotaPlan }).where(eq(users.id, userId));

  return {
    plan: record.plan,
    quotaPlan,
    license: {
      id: license.id,
      kind,
      kindName: tariff.name,
      plan: record.plan,
      seats: license.totalSeats,
      seatsLeft: license.totalSeats,
      validUntil,
    },
  };
}

/** Результат активации токена «Тестировщика»: без срока и без мест. */
export interface TesterActivationResult {
  plan: "tester";
  quotaPlan: BudgetPlan;
}

/**
 * Включает тариф «Тестировщик» аккаунту, который ввёл токен из env
 * `CODESAGE_TESTER_TOKENS` (проверку токена делает роут `isTesterToken`).
 *
 * В отличие от ключа вуза токен не одноразовый и ничего не «съедает»: он
 * просто поднимает `users.plan` до `tester`. Повторный ввод идемпотентен,
 * срок действия тарифа не ограничен — снять его можно только сменой тарифа в
 * БД.
 */
export async function activateTesterToken(userId: string): Promise<TesterActivationResult> {
  const db = getDb();
  const [updated] = await db
    .update(users)
    .set({ plan: "tester" })
    .where(eq(users.id, userId))
    .returning({ id: users.id });

  if (!updated) {
    throw new LicenseError("not_found", "Аккаунт не найден.");
  }

  return { plan: "tester", quotaPlan: "tester" };
}
