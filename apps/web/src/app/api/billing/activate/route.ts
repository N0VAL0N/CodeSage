import { NextResponse } from "next/server";

import { isLicenseCode, normalizeActivationCode } from "@/lib/billing/key-code";
import {
  LicenseError,
  activateLicenseClaim,
  activateLicenseKey,
  activateTesterToken,
  type LicenseErrorCode,
} from "@/lib/billing/license-logic";
import { TESTER_TOKENS_ENV, isTesterToken } from "@/lib/billing/tester-token";
import { getSessionUser } from "@/lib/server/auth";
import { safeCheckRateLimit, getClientKey, isSameOrigin } from "@/lib/server/rate-limit";

/** Попыток активации в минуту с одного IP: операция редкая, но пишет в БД. */
const RATE_LIMIT = Number(process.env.BILLING_ACTIVATE_RATE_LIMIT ?? 10);
const RATE_WINDOW_MS = 60_000;

const STATUS_BY_CODE: Record<LicenseErrorCode, number> = {
  not_found: 404,
  already_used: 409,
  expired: 409,
  no_seats: 403,
};

/**
 * Активация кода. Один роут на три продуктовых сценария, потому что поле в
 * профиле одно — «введите ключ»:
 *
 * 1. Токен из env `CODESAGE_TESTER_TOKENS` → тариф «Тестировщик» (не тратится).
 * 2. Ключ лицензии `CODESAGE-LIC-…` (выдаётся после оплаты) → организация и
 *    лицензия с владельцем: появляется право создавать классы и места для учеников.
 * 3. Личный ключ ученика `CODESAGE-XXXX-XXXX` (печатает преподаватель в классе)
 *    → тариф лицензии, место в ней и запись в класс.
 *
 * Ключ привязывается к аккаунту, поэтому роут требует сессию: без входа ответ
 * 401 (не 500 и не «активировано в никуда»). Локально вместо формы можно задать
 * `CODESAGE_DEV_USER_ID` — эта подстановка живёт в `src/lib/server/auth.ts` и в
 * продакшене полностью игнорируется.
 */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "Источник запроса не совпадает с хостом" }, { status: 403 });
  }

  const limit = await safeCheckRateLimit(getClientKey(req), { limit: RATE_LIMIT, windowMs: RATE_WINDOW_MS });
  if (!limit.ok) {
    return NextResponse.json(
      { error: `Слишком много попыток: не чаще ${RATE_LIMIT} в минуту` },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  const user = await getSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { error: "Активация ключа доступна после входа в аккаунт" },
      { status: 401 },
    );
  }

  let code: unknown;
  try {
    const body = (await req.json()) as { code?: unknown };
    code = body.code;
  } catch {
    return NextResponse.json({ error: "Тело запроса должно быть JSON" }, { status: 400 });
  }

  if (typeof code !== "string" || code.trim().length === 0) {
    return NextResponse.json({ error: "Введите код активации" }, { status: 400 });
  }

  try {
    if (isTesterToken(code, process.env[TESTER_TOKENS_ENV])) {
      const tester = await activateTesterToken(user.id);
      return NextResponse.json(tester);
    }

    // Ключ лицензии узнаётся по префиксу: это покупка преподавателя, а не место.
    if (isLicenseCode(normalizeActivationCode(code))) {
      const claim = await activateLicenseClaim(user.id, code, { ownerName: user.name });
      return NextResponse.json(claim);
    }

    const result = await activateLicenseKey(user.id, code);
    return NextResponse.json(result);
  } catch (error: unknown) {
    if (error instanceof LicenseError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: STATUS_BY_CODE[error.code] },
      );
    }

    console.error("[Billing] Активация не удалась:", error);
    const notConfigured = error instanceof Error && /DATABASE_URL/.test(error.message);
    return NextResponse.json(
      {
        error: notConfigured
          ? "База данных не настроена: активация временно недоступна"
          : "Не удалось активировать ключ",
      },
      { status: 503 },
    );
  }
}
