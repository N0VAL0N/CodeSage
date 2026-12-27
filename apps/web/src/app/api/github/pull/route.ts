import { NextResponse } from "next/server";

import { readJson, tooManyRequests } from "@/lib/server/api-errors";
import { getSessionUser } from "@/lib/server/auth";
import { githubErrorResponse, pullFromGithub } from "@/lib/server/github";
import { getClientKey, isSameOrigin, safeCheckRateLimit } from "@/lib/server/rate-limit";

/**
 * Pull из GitHub: `{ repo, branch }` → файлы ветки для песочницы.
 *
 * Пустая ветка — ветка по умолчанию репозитория. Ответ содержит только текст
 * форматов воркспейса: бинарь и секреты в браузер не уходят.
 */

/** Pull-ов в минуту с одного IP. */
const RATE_LIMIT = Number(process.env.GITHUB_RATE_LIMIT ?? 20);
const RATE_WINDOW_MS = 60_000;

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "Источник запроса не совпадает с хостом" }, { status: 403 });
  }

  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });

  const limit = await safeCheckRateLimit(`github:pull:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });
  if (!limit.ok) {
    return tooManyRequests(`Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);
  }

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: "Тело запроса должно быть JSON" }, { status: 400 });

  try {
    const result = await pullFromGithub(user.id, {
      repo: typeof body.repo === "string" ? body.repo : "",
      branch: typeof body.branch === "string" ? body.branch : "",
    });

    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return githubErrorResponse(error);
  }
}
