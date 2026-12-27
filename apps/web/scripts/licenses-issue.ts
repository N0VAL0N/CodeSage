import * as dotenv from "dotenv";

import { getDb } from "../src/db";
import { licenseKeys } from "../src/db/schema";
import { institutionKind, institutionQuote, INSTITUTION_KINDS, type InstitutionKind } from "../src/lib/billing/catalog";
import { generateLicenseCode } from "../src/lib/billing/key-code";

dotenv.config({ path: ".env.local" });

/**
 * Выдача ключа лицензии: «купил → ввёл ключ в профиле → появилось право
 * создавать классы и места для учеников».
 *
 * Использование: npx tsx scripts/licenses-issue.ts <kind> <seats> [plan] [months]
 *   kind   — `teacher` | `university` | `company` (по умолчанию `teacher`);
 *   seats  — мест в лицензии (не меньше минимального пакета вида);
 *   plan   — тариф мест: `pro` (по умолчанию), `student_pro`, `team`, `tester`,
 *            `unlimited` (маппинг — `src/lib/billing/plan.ts`);
 *   months — срок действия лицензии с момента активации ключа (по умолчанию 12).
 *
 * Скрипт НЕ создаёт организацию и лицензию: он печатает код, который менеджер
 * отправляет покупателю после оплаты. Погашение ключа в профиле создаёт
 * владельца лицензии (`activateLicenseClaim`), и только владелец получает право
 * вести классы и печатать личные ключи учеников внутри своих классов.
 */

const ALLOWED_PLANS = new Set(["pro", "student_pro", "student_edu", "standard", "team", "tester", "unlimited"]);

const RAW_KIND = process.argv[2] ?? "teacher";
const SEATS_ARG = Number.parseInt(process.argv[3] ?? "1", 10);
const PLAN = process.argv[4] ?? "pro";
const MONTHS_ARG = Number.parseInt(process.argv[5] ?? "12", 10);

function fail(message: string): never {
  console.error(`❌ ${message}`);
  process.exit(1);
}

const KIND: InstitutionKind =
  institutionKind(RAW_KIND) ??
  fail(`Неизвестный вид организации «${RAW_KIND}». Допустимо: ${INSTITUTION_KINDS.join(", ")}`);

if (!Number.isInteger(SEATS_ARG) || SEATS_ARG <= 0) {
  fail("Количество мест должно быть положительным целым числом");
}
if (!ALLOWED_PLANS.has(PLAN)) {
  fail(`Неизвестный тариф «${PLAN}». Допустимо: ${[...ALLOWED_PLANS].join(", ")}`);
}
if (!Number.isInteger(MONTHS_ARG) || MONTHS_ARG <= 0 || MONTHS_ARG > 60) {
  fail("Срок действия — целое число месяцев от 1 до 60");
}

/** Мест меньше минимального пакета не продаём: считаем по каталогу. */
const quote = institutionQuote(KIND, SEATS_ARG);

async function main(): Promise<void> {
  const db = getDb();
  const keyCode = generateLicenseCode();

  await db.insert(licenseKeys).values({
    keyCode,
    kind: KIND,
    plan: PLAN,
    seats: quote.seats,
    months: MONTHS_ARG,
  });

  console.log(`\n✅ Ключ лицензии: ${keyCode}\n`);
  console.log(`Вид: ${quote.name} · мест: ${quote.seats} · тариф мест: ${PLAN}`);
  console.log(`Смета: ${quote.perSeatRub} ₽ / место, итого ${quote.totalRub} ₽ в месяц`);
  console.log(`Срок лицензии после активации: ${MONTHS_ARG} мес.`);
  console.log("\nПередайте ключ покупателю: он вводит его в профиле → «Активировать».");
  console.log("После активации появляется право создавать классы, а внутри класса — личные ключи учеников.");
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error("❌ Не удалось выдать ключ лицензии:", error);
    process.exit(1);
  });
