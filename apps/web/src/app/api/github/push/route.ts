import { NextResponse } from "next/server";

import type { PushFile } from "@/lib/github/repo";
import { readJson, tooManyRequests } from "@/lib/server/api-errors";
import { getSessionUser } from "@/lib/server/auth";
import { githubErrorResponse, pushToGithub } from "@/lib/server/github";
import { getClientKey, isSameOrigin, safeCheckRateLimit } from "@/lib/server/rate-limit";

/**
 * Push песочницы в GitHub: `{ repo, branch, message, files }` → коммит в ветке.
 *
 * Токен берётся из KV на сервере — клиент его не присылает и не знает. Файлы
 * фильтруются по путям (`.env`, `node_modules`, сборки отбрасываются), лимиты
 * объёма проверяются до запроса к GitHub: serverless-функция не должна падать
 * на теле в несколько мегабайт.
 */

/** Push-ей в минуту с одного IP: каждый — это десятки запросов к GitHub. */
const RATE_LIMIT = Number(process.env.GITHUB_RATE_LIMIT ?? 20);
const RATE_WINDOW_MS = 60_000;

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "Источник запроса не совпадает с хостом" }, { status: 403 });
  }

  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });

  const limit = await safeCheckRateLimit(`github:push:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });
  if (!limit.ok) {
    return tooManyRequests(`Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);
  }

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: "Тело запроса должно быть JSON" }, { status: 400 });

  try {
    const result = await pushToGithub(user.id, {
      repo: typeof body.repo === "string" ? body.repo : "",
      branch: typeof body.branch === "string" ? body.branch : "",
      message: typeof body.message === "string" ? body.message : "",
      files: Array.isArray(body.files) ? (body.files as PushFile[]) : [],
    });

    return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return githubErrorResponse(error);
  }
}
