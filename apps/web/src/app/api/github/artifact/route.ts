import { NextResponse } from "next/server";

import { tooManyRequests } from "@/lib/server/api-errors";
import { getSessionUser } from "@/lib/server/auth";
import { downloadGithubArtifact, githubErrorResponse } from "@/lib/server/github";
import { getClientKey, safeCheckRateLimit } from "@/lib/server/rate-limit";

/**
 * Скачивание артефакта сборки (APK): `GET ?repo=owner/repo&run=<id>&artifact=<id>`.
 *
 * GitHub отдаёт архив только с токеном, а токен в браузер не уходит — сервер
 * стримит zip клиенту с `Content-Disposition: attachment`. Ссылку на этот роут
 * возвращает `/api/github/runs`, её же показывает агент в чате.
 */

/** Скачиваний в минуту с одного IP: каждый — это стрим архива из GitHub. */
const RATE_LIMIT = Number(process.env.GITHUB_RATE_LIMIT ?? 20);
const RATE_WINDOW_MS = 60_000;

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });

  const limit = await safeCheckRateLimit(`github:artifact:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });
  if (!limit.ok) {
    return tooManyRequests(`Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);
  }

  const url = new URL(req.url);
  const runRaw = url.searchParams.get("run") ?? "";
  const artifactRaw = url.searchParams.get("artifact") ?? "";

  try {
    const file = await downloadGithubArtifact(user.id, {
      repo: url.searchParams.get("repo") ?? "",
      runId: Number(runRaw),
      artifactId: artifactRaw ? Number(artifactRaw) : undefined,
    });

    return new NextResponse(file.body, {
      status: 200,
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="${file.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error: unknown) {
    return githubErrorResponse(error);
  }
}
