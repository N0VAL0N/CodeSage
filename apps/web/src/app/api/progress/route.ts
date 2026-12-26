import { NextResponse } from "next/server";

import { databaseUnavailable, readJson, tooManyRequests } from "@/lib/server/api-errors";
import { getSessionUser } from "@/lib/server/auth";
import { mergeAndSave, readProgress, recordStep } from "@/lib/server/progress";
import { safeCheckRateLimit, getClientKey, isSameOrigin } from "@/lib/server/rate-limit";

/**
 * Прогресс ученика в БД.
 *
 * GET — снимок для синхронизации после входа (гостю 401: его прогресс живёт в
 * localStorage). POST — два режима:
 *   `{ progress }` — слить локальный снимок с серверным (переход гость → аккаунт);
 *   `{ step: { key, xp } }` — закрыть шаг (идемпотентно по ключу).
 *
 * Роут не тратит токенов модели, поэтому лимит мягкий: это обычные запросы.
 */

const RATE_LIMIT = Number(process.env.PROGRESS_RATE_LIMIT ?? 60);
const MAX_KEY_CHARS = 120;

function unauthorized() {
  return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });
}

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorized();

  try {
    return NextResponse.json({ progress: await readProgress(user.id) });
  } catch (error: unknown) {
    return databaseUnavailable(error);
  }
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "Источник запроса не совпадает с хостом" }, { status: 403 });
  }

  const user = await getSessionUser(req);
  if (!user) return unauthorized();

  const limit = await safeCheckRateLimit(`progress:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: 60_000,
  });
  if (!limit.ok) {
    return tooManyRequests(
      `Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`,
      limit.retryAfterSec,
    );
  }

  const body = await readJson(req);
  if (!body) {
    return NextResponse.json({ error: "Тело запроса должно быть JSON" }, { status: 400 });
  }

  try {
    if (body.step && typeof body.step === "object" && !Array.isArray(body.step)) {
      const step = body.step as { key?: unknown; xp?: unknown };
      const key =
        typeof step.key === "string" && step.key.length > 0
          ? step.key.slice(0, MAX_KEY_CHARS)
          : null;
      const xp = Number(step.xp);

      const progress = await recordStep(user.id, {
        key,
        xp: Number.isFinite(xp) && xp > 0 ? xp : 0,
      });

      return NextResponse.json({ progress });
    }

    const progress = await mergeAndSave(user.id, body.progress);
    return NextResponse.json({ progress });
  } catch (error: unknown) {
    return databaseUnavailable(error);
  }
}
