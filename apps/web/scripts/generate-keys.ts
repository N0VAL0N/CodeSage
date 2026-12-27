import crypto from "node:crypto";

import * as dotenv from "dotenv";
import { eq } from "drizzle-orm";

import { getDb } from "../src/db";
import { activationKeys, organizations, orgLicenses } from "../src/db/schema";
import {
  INSTITUTION_KINDS,
  institutionKind,
  type InstitutionKind,
} from "../src/lib/billing/catalog";

dotenv.config({ path: ".env.local" });

/**
 * АДМИНСКИЙ генератор ключей-мест (обход продуктового потока).
 * Использование: npx tsx scripts/generate-keys.ts "МГУ" 100 [plan] [kind]
 *
 * Продуктовый путь другой: `licenses:issue` выдаёт ключ лицензии → покупатель
 * вводит его в профиле → право вести классы появляется у владельца лицензии, а
 * личные ключи учеников преподаватель печатает уже внутри своего класса. Этот
 * скрипт создаёт организацию, лицензию **без владельца** и сразу пачку ключей-
 * мест — им пользуется поддержка, когда ключи нужны «прямо сейчас» (например,
 * старые договоры с ВУЗами). Права вести классы такая лицензия не даёт никому:
 * владельца у неё нет (`org_licenses.owner_user_id = null`).
 *
 * Ключ живёт в `activation_keys` и привязан к лицензии организации. Студент
 * активирует его через `/api/billing/activate` — только после входа в аккаунт.
 * `plan` — `student_pro` (по умолчанию, Standard), `pro` (Pro), `team`
 * (Team), `tester` («Тестировщик», обычно выдаётся токеном из env
 * `CODESAGE_TESTER_TOKENS`) или `unlimited` (внутренний безлимит); старые
 * алиасы `generator` / `student_generator` / `pro_plus` продолжают работать и
 * дают Team. Маппинг — `src/lib/billing/plan.ts`.
 *
 * `kind` — вид организации (`teacher` | `university` | `company`, по умолчанию
 * `university`) — метка лицензии из `INSTITUTION_CATALOG`.
 */

const ORG_NAME = process.argv[2] || "Тестовый ВУЗ";
const SEATS_COUNT = Number.parseInt(process.argv[3] || "50", 10);
const LICENSE_PLAN = process.argv[4] || "student_pro";

/** Вид организации из аргумента; неизвестный — отказ до похода в БД. */
function resolveLicenseKind(value: string | undefined): InstitutionKind {
  const kind = institutionKind(value ?? "university");
  if (kind) return kind;

  console.error(
    `❌ Неизвестный вид организации «${value}». Допустимо: ${INSTITUTION_KINDS.join(", ")}`,
  );
  throw new Error(`Неизвестный вид организации: ${value}`);
}

const LICENSE_KIND = resolveLicenseKind(process.argv[5]);

if (!Number.isInteger(SEATS_COUNT) || SEATS_COUNT <= 0) {
  console.error("❌ Количество мест должно быть положительным целым числом");
  process.exit(1);
}

const ALLOWED_PLANS = new Set([
  "student_pro",
  "student_edu",
  "standard",
  "pro",
  "team",
  "generator",
  "student_generator",
  "pro_plus",
  "tester",
  "unlimited",
]);

if (!ALLOWED_PLANS.has(LICENSE_PLAN)) {
  console.error(
    `❌ Неизвестный тариф «${LICENSE_PLAN}». Допустимо: ${[...ALLOWED_PLANS].join(", ")}`,
  );
  process.exit(1);
}

/** 4 байта энтропии на две группы: CODESAGE-AB12-CD34. */
function generateKeyCode(): string {
  const part1 = crypto.randomBytes(2).toString("hex").toUpperCase();
  const part2 = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `CODESAGE-${part1}-${part2}`;
}

async function main(): Promise<void> {
  const db = getDb();

  console.log(
    `[Init] Генерация ${SEATS_COUNT} ключей для организации: "${ORG_NAME}" (тариф ${LICENSE_PLAN}, вид ${LICENSE_KIND})...`,
  );

  let org = await db.query.organizations.findFirst({
    where: eq(organizations.name, ORG_NAME),
  });

  if (!org) {
    const [newOrg] = await db
      .insert(organizations)
      .values({ name: ORG_NAME, domain: "edu.ru" })
      .returning();
    org = newOrg;
    console.log(`✅ Создана новая организация: ${org.id}`);
  } else {
    console.log(`ℹ️ Организация уже существует: ${org.id}`);
  }

  const validUntil = new Date();
  validUntil.setFullYear(validUntil.getFullYear() + 1);

  const [license] = await db
    .insert(orgLicenses)
    .values({
      orgId: org.id,
      kind: LICENSE_KIND,
      plan: LICENSE_PLAN,
      totalSeats: SEATS_COUNT,
      usedSeats: 0,
      validUntil,
    })
    .returning();

  if (!license) {
    throw new Error("Не удалось создать лицензию");
  }

  console.log(`✅ Лицензия создана. ID: ${license.id}, Мест: ${SEATS_COUNT}`);

  // Уникальность проверяем локально: коллизия в 4 байта маловероятна, но
  // падать на нарушении unique-констрейнта посреди вставки не хочется.
  const codes = new Set<string>();
  while (codes.size < SEATS_COUNT) codes.add(generateKeyCode());

  const generatedCodes = [...codes];
  await db.insert(activationKeys).values(
    generatedCodes.map((keyCode) => ({ licenseId: license.id, keyCode })),
  );

  console.log(`\n🎉 Успешно сгенерировано ${generatedCodes.length} ключей!\n`);
  console.log(`=== СПИСОК КЛЮЧЕЙ ДЛЯ "${ORG_NAME}" ===`);
  generatedCodes.forEach((code, index) => {
    console.log(`${index + 1}. ${code}`);
  });
  console.log('\nПередайте ключи студентам: они активируют их после входа в аккаунт.');
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error("❌ Ошибка генерации:", error);
    process.exit(1);
  });
