import { NextResponse } from "next/server";

import { tooManyRequests } from "@/lib/server/api-errors";
import { getSessionUser } from "@/lib/server/auth";
import { getGithubRuns, githubErrorResponse } from "@/lib/server/github";
import { getClientKey, safeCheckRateLimit } from "@/lib/server/rate-limit";

/**
 * Сборки GitHub Actions: `GET ?repo=owner/repo&branch=main` → последние запуски,
 * артефакты свежего (ссылка на скачивание — наш роут `/api/github/artifact`) и
 * адрес GitHub Pages, если он включён. Ничего не меняет.
 */

/** Запросов в минуту с одного IP. */
const RATE_LIMIT = Number(process.env.GITHUB_RATE_LIMIT ?? 20);
const RATE_WINDOW_MS = 60_000;

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });

  const limit = await safeCheckRateLimit(`github:runs:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });
  if (!limit.ok) {
    return tooManyRequests(`Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);
  }

  const url = new URL(req.url);

  try {
    const result = await getGithubRuns(user.id, {
      repo: url.searchParams.get("repo") ?? "",
      branch: url.searchParams.get("branch") ?? "",
    });

    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return githubErrorResponse(error);
  }
}
