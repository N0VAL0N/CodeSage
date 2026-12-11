import { NextResponse } from "next/server";

import { LicenseError, activateLicenseKey, type LicenseErrorCode } from "@/lib/billing/license-logic";
import { checkRateLimit, getClientKey, isSameOrigin } from "@/lib/server/rate-limit";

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
 * Авторизации в проекте ещё нет (блок 9 в `Plan.md`), поэтому роут по умолчанию
 * закрыт: привязывать ключ к «заглушке» нельзя — лицензия уедет в никуда.
 * Для локальной проверки можно явно задать `CODESAGE_DEV_USER_ID` (только вне
 * продакшена), после блока 9 здесь появится сессия пользователя.
 */
function getCurrentUserId(): string | null {
  if (process.env.NODE_ENV === "production") return null;
  return process.env.CODESAGE_DEV_USER_ID?.trim() || null;
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "Источник запроса не совпадает с хостом" }, { status: 403 });
  }

  const limit = checkRateLimit(getClientKey(req), { limit: RATE_LIMIT, windowMs: RATE_WINDOW_MS });
  if (!limit.ok) {
    return NextResponse.json(
      { error: `Слишком много попыток: не чаще ${RATE_LIMIT} в минуту` },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  const userId = getCurrentUserId();
  if (!userId) {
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
    const result = await activateLicenseKey(userId, code);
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
