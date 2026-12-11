import { and, eq, sql } from "drizzle-orm";

import { getDb } from "@/db";
import { activationKeys, orgLicenses } from "@/db/schema";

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
}

/**
 * Активирует ключ вуза/школы для конкретного пользователя.
 *
 * Проверяет: ключ существует, не использован, лицензия не истекла, есть места.
 * Ключ забирается условным `UPDATE ... WHERE is_used = false` — это атомарно,
 * поэтому два одновременных запроса не активируют один код дважды.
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

  // TODO(блок 9 в Plan.md): выдать Pro-подписку — у `users` пока нет полей тарифа.
  return {
    plan: updated.plan,
    validUntil: updated.validUntil,
    seatsLeft: Math.max(0, updated.totalSeats - updated.usedSeats),
  };
}
