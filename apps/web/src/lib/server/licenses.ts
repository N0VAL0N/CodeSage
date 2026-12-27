import { count, desc, eq, inArray } from "drizzle-orm";

import { getDb } from "@/db";
import { activationKeys, orgLicenses } from "@/db/schema";
import { institutionKind, institutionTariff, type InstitutionKind } from "@/lib/billing/catalog";
import { isActiveClassLicense } from "@/lib/billing/institution";

/**
 * Лицензии, которыми владеет пользователь.
 *
 * Владение — это `org_licenses.ownerUserId`: лицензию создаёт погашение ключа
 * лицензии в профиле (`activateLicenseClaim`). Ученик, активировавший личное
 * место, владельцем не становится и право вести классы не получает — иначе один
 * студент мог бы открывать классы по чужой лицензии.
 *
 * «Свободные места» считаются по выданным ключам, а не по активированным:
 * преподаватель занимает место в тот момент, когда печатает ключ для ученика.
 */

export interface OwnedLicenseSummary {
  id: string;
  kind: InstitutionKind;
  kindName: string;
  plan: string;
  /** Всего мест в лицензии. */
  seats: number;
  /** Сколько ключей уже выдано (каждый выданый ключ занимает место). */
  issuedKeys: number;
  /** Сколько ключей ученики уже активировали. */
  usedSeats: number;
  seatsLeft: number;
  validUntil: string;
  /** Срок не истёк: только активная лицензия даёт право вести классы. */
  active: boolean;
}

export async function listOwnedLicenses(userId: string): Promise<OwnedLicenseSummary[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: orgLicenses.id,
      kind: orgLicenses.kind,
      plan: orgLicenses.plan,
      totalSeats: orgLicenses.totalSeats,
      usedSeats: orgLicenses.usedSeats,
      validUntil: orgLicenses.validUntil,
    })
    .from(orgLicenses)
    .where(eq(orgLicenses.ownerUserId, userId))
    .orderBy(desc(orgLicenses.validUntil));

  if (rows.length === 0) return [];

  const issued = await db
    .select({ licenseId: activationKeys.licenseId, keys: count() })
    .from(activationKeys)
    .where(
      inArray(
        activationKeys.licenseId,
        rows.map((row) => row.id),
      ),
    )
    .groupBy(activationKeys.licenseId);

  const issuedByLicense = new Map(issued.map((row) => [row.licenseId, Number(row.keys)]));

  return rows.map((row) => {
    const kind = institutionKind(row.kind) ?? "teacher";
    const issuedKeys = issuedByLicense.get(row.id) ?? 0;

    return {
      id: row.id,
      kind,
      kindName: institutionTariff(kind).name,
      plan: row.plan,
      seats: row.totalSeats,
      issuedKeys,
      usedSeats: row.usedSeats,
      seatsLeft: Math.max(0, row.totalSeats - issuedKeys),
      validUntil: row.validUntil.toISOString(),
      active: isActiveClassLicense({ kind: row.kind, validUntil: row.validUntil }),
    };
  });
}

/** Активная лицензия владельца — та, из которой преподаватель выдаёт ключи. */
export async function activeOwnedLicense(userId: string): Promise<OwnedLicenseSummary | null> {
  const licenses = await listOwnedLicenses(userId);
  return licenses.find((license) => license.active) ?? null;
}
