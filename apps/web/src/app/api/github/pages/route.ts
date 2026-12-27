import { NextResponse } from "next/server";

import { readJson, tooManyRequests } from "@/lib/server/api-errors";
import { getSessionUser } from "@/lib/server/auth";
import { enableGithubPages, githubErrorResponse } from "@/lib/server/github";
import { getClientKey, isSameOrigin, safeCheckRateLimit } from "@/lib/server/rate-limit";

/**
 * Включение GitHub Pages: `{ repo, branch? }`.
 *
 * Без `branch` — режим GitHub Actions (страницу выкладывает `deploy-pages`,
 * как в шаблоне «ТГ-бот: мини-приложение»), с `branch` — раздача из ветки.
 * Уже включённый Pages возвращает свой адрес, а не ошибку.
 */

/** Запросов в минуту с одного IP. */
const RATE_LIMIT = Number(process.env.GITHUB_RATE_LIMIT ?? 20);
const RATE_WINDOW_MS = 60_000;

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "Источник запроса не совпадает с хостом" }, { status: 403 });
  }

  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });

  const limit = await safeCheckRateLimit(`github:pages:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });
  if (!limit.ok) {
    return tooManyRequests(`Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);
  }

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: "Тело запроса должно быть JSON" }, { status: 400 });

  try {
    const result = await enableGithubPages(user.id, {
      repo: typeof body.repo === "string" ? body.repo : "",
      branch: typeof body.branch === "string" ? body.branch : undefined,
    });

    return NextResponse.json(result, { status: result.created ? 201 : 200, headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return githubErrorResponse(error);
  }
}
