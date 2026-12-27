import { NextResponse } from "next/server";

import { readJson, tooManyRequests } from "@/lib/server/api-errors";
import { getSessionUser } from "@/lib/server/auth";
import { connectGithub, disconnectGithub, getGithubStatus, githubErrorResponse } from "@/lib/server/github";
import { getClientKey, isSameOrigin, safeCheckRateLimit } from "@/lib/server/rate-limit";

/**
 * Подключение GitHub: токен живёт только на сервере.
 *
 * GET — «подключён ли» (логин, без токена), POST — сохранить PAT в KV,
 * DELETE — забыть его. Наружу токен не уходит ни в одном ответе: браузер знает
 * только имя аккаунта, а push/pull делает сервер (`/api/github/push|pull`).
 */

/** Попыток подключения в минуту с одного IP. */
const RATE_LIMIT = Number(process.env.GITHUB_RATE_LIMIT ?? 20);
const RATE_WINDOW_MS = 60_000;

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });

  return NextResponse.json(await getGithubStatus(user.id), {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "Источник запроса не совпадает с хостом" }, { status: 403 });
  }

  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });

  const limit = await safeCheckRateLimit(`github:connect:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });
  if (!limit.ok) {
    return tooManyRequests(`Слишком много попыток: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);
  }

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: "Тело запроса должно быть JSON" }, { status: 400 });
  if (typeof body.token !== "string" || body.token.trim().length === 0) {
    return NextResponse.json({ error: "Вставьте токен GitHub в поле token" }, { status: 400 });
  }

  try {
    const connected = await connectGithub(user.id, body.token);
    return NextResponse.json(connected, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return githubErrorResponse(error);
  }
}

export async function DELETE(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "Источник запроса не совпадает с хостом" }, { status: 403 });
  }

  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });

  try {
    await disconnectGithub(user.id);
    return NextResponse.json({ connected: false }, { headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return githubErrorResponse(error);
  }
}
