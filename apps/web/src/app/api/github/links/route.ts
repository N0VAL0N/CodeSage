import { NextResponse } from "next/server";

import { databaseUnavailable, readJson, tooManyRequests } from "@/lib/server/api-errors";
import { getSessionUser } from "@/lib/server/auth";
import {
  deleteGithubLink,
  listGithubLinks,
  normalizeGithubLinkInput,
  saveGithubLink,
} from "@/lib/server/github-links";
import { getClientKey, isSameOrigin, safeCheckRateLimit } from "@/lib/server/rate-limit";

/**
 * Привязки проектов к репозиториям GitHub.
 *
 * GET — список привязок пользователя, PUT — привязать/обновить проект
 * (`{ sessionId, repo, branch? }`), DELETE — отвязать проект
 * (`?sessionId=…`). Токен GitHub для этого не нужен: привязка живёт в БД сама
 * по себе, а при отключении GitHub её удаляет `disconnectGithub`.
 */

/** Запросов в минуту с одного IP. */
const RATE_LIMIT = Number(process.env.GITHUB_RATE_LIMIT ?? 20);
const RATE_WINDOW_MS = 60_000;

async function guard(req: Request, action: string): Promise<NextResponse | null> {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "Источник запроса не совпадает с хостом" }, { status: 403 });
  }

  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });

  const limit = await safeCheckRateLimit(`github:links:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });
  if (!limit.ok) {
    return tooManyRequests(`Слишком много запросов (${action}): не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);
  }

  return null;
}

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });

  try {
    return NextResponse.json(
      { links: await listGithubLinks(user.id) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error: unknown) {
    return databaseUnavailable(error);
  }
}

export async function PUT(req: Request) {
  const denied = await guard(req, "привязка проекта");
  if (denied) return denied;

  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: "Тело запроса должно быть JSON" }, { status: 400 });

  const parsed = normalizeGithubLinkInput(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const link = await saveGithubLink(user.id, parsed.value);
    return NextResponse.json({ link }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return databaseUnavailable(error);
  }
}

export async function DELETE(req: Request) {
  const denied = await guard(req, "отвязка проекта");
  if (denied) return denied;

  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });

  const sessionId = new URL(req.url).searchParams.get("sessionId")?.trim() ?? "";
  if (sessionId.length === 0) {
    return NextResponse.json({ error: "Не указан проект (sessionId)." }, { status: 400 });
  }

  try {
    await deleteGithubLink(user.id, sessionId);
    return NextResponse.json({ removed: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return databaseUnavailable(error);
  }
}
