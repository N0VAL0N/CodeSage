import { NextResponse } from "next/server";

import { readJson, tooManyRequests } from "@/lib/server/api-errors";
import { getSessionUser } from "@/lib/server/auth";
import { githubErrorResponse, setGithubSecret } from "@/lib/server/github";
import { getClientKey, isSameOrigin, safeCheckRateLimit } from "@/lib/server/rate-limit";

/**
 * Секреты GitHub Actions: `{ repo, name, value }`.
 *
 * Значение шифруется на сервере ключом репозитория и уходит в GitHub уже
 * запечатанным: открытый текст не возвращается клиенту и не хранится у нас.
 * Нужен токен со scope `repo` — отдельного scope `secrets` у классических
 * токенов нет.
 */

/** Запросов в минуту с одного IP. */
const RATE_LIMIT = Number(process.env.GITHUB_RATE_LIMIT ?? 20);
const RATE_WINDOW_MS = 60_000;

export async function PUT(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "Источник запроса не совпадает с хостом" }, { status: 403 });
  }

  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });

  const limit = await safeCheckRateLimit(`github:secrets:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });
  if (!limit.ok) {
    return tooManyRequests(`Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);
  }

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: "Тело запроса должно быть JSON" }, { status: 400 });

  try {
    const result = await setGithubSecret(user.id, {
      repo: typeof body.repo === "string" ? body.repo : "",
      name: typeof body.name === "string" ? body.name : "",
      value: typeof body.value === "string" ? body.value : "",
    });

    // В ответе только имя и репозиторий: значение секрета не покидает сервер.
    return NextResponse.json(
      { repo: result.repo, name: result.name },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error: unknown) {
    return githubErrorResponse(error);
  }
}
