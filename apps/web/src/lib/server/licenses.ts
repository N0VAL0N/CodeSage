import { count, desc, eq, inArray } from "drizzle-orm";

import { getDb } from "@/db";
import { activationKeys, orgLicenses, organizations, users } from "@/db/schema";
import { institutionKind, institutionTariff, type InstitutionKind } from "@/lib/billing/catalog";
import { freeLicenseTemplate, isActiveClassLicense } from "@/lib/billing/institution";
import { budgetPlanFromDb, planLabel } from "@/lib/billing/plan";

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

/**
 * Активная лицензия для работы с ключами класса.
 *
 * «Тестировщик» и безлимит получают полную свободу без покупки: если у них
 * лицензии ещё нет, сервер заводит её сам по шаблону `freeLicenseTemplate`
 * (вид «Преподаватель», 1000 мест, 10 лет). Так флаг из env не превращается в
 * «сначала купи ключ, потом тестируй». Остальным тарифам возвращаем `null` —
 * им нужна настоящая лицензия из профиля.
 *
 * Параллельные запросы могут создать две лицензии: это внутренний тариф, гонка
 * безвредна (места общие, ключи всё равно привязаны к классу), а лишний запрос
 * в БД хуже, чем лишняя строка.
 */
export async function ensureOwnedLicense(userId: string): Promise<OwnedLicenseSummary | null> {
  const active = await activeOwnedLicense(userId);
  if (active) return active;

  const db = getDb();
  const [user] = await db.select({ plan: users.plan }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user) return null;

  const plan = budgetPlanFromDb(user.plan);
  const template = freeLicenseTemplate(plan);
  if (!template) return null;

  const [org] = await db
    .insert(organizations)
    .values({ name: `${institutionTariff(template.kind).name} · ${planLabel(plan)}` })
    .returning({ id: organizations.id });
  if (!org) return null;

  const validUntil = new Date();
  validUntil.setMonth(validUntil.getMonth() + template.months);

  await db.insert(orgLicenses).values({
    orgId: org.id,
    kind: template.kind,
    plan: template.plan,
    ownerUserId: userId,
    totalSeats: template.seats,
    usedSeats: 0,
    validUntil,
  });

  return activeOwnedLicense(userId);
}
