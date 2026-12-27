import { NextResponse } from "next/server";

import { getSessionUser } from "@/lib/server/auth";
import { connectGithub, githubErrorResponse } from "@/lib/server/github";
import {
  GITHUB_OAUTH_ERROR_COOKIE,
  GITHUB_OAUTH_STATE_COOKIE,
  exchangeGithubOAuthCode,
  githubOAuthRedirectUri,
  readGithubOAuthConfig,
} from "@/lib/server/github-oauth";

/**
 * Возврат из GitHub OAuth: `code` + `state` → токен → KV (тот же ключ, что PAT).
 *
 * Успех — редирект обратно в `/project`: панель «GitHub» на монтировании сама
 * перечитает подключение и покажет `@login`. Ошибку кладём в короткую cookie —
 * её прочитает и удалит панель, поэтому неудачный вход не проходит молча.
 */

/** Куда возвращаем пользователя после входа. */
const RETURN_PATH = "/project";
/** Сколько секунд живёт сообщение об ошибке в cookie. */
const ERROR_COOKIE_TTL_SEC = 120;

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;

  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return part.slice(index + 1).trim();
    }
  }

  return null;
}

function back(origin: string, error: string | null): NextResponse {
  const response = NextResponse.redirect(new URL(RETURN_PATH, origin));

  // state больше не нужен ни при успехе, ни при ошибке.
  response.cookies.set(GITHUB_OAUTH_STATE_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/api/github/oauth",
    maxAge: 0,
  });

  if (error) {
    response.cookies.set(GITHUB_OAUTH_ERROR_COOKIE, error.slice(0, 200), {
      httpOnly: false,
      sameSite: "lax",
      path: "/",
      maxAge: ERROR_COOKIE_TTL_SEC,
    });
  } else {
    response.cookies.set(GITHUB_OAUTH_ERROR_COOKIE, "", {
      httpOnly: false,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
  }

  return response;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const redirectUri = githubOAuthRedirectUri(req);
  const origin = new URL(redirectUri).origin;

  const config = readGithubOAuthConfig();
  if (!config) {
    return back(origin, "Вход через GitHub не настроен: обратитесь к администратору сервиса.");
  }

  const user = await getSessionUser(req);
  if (!user) return NextResponse.redirect(new URL("/login", origin));

  const denied = url.searchParams.get("error");
  if (denied) {
    return back(
      origin,
      denied === "access_denied"
        ? "Доступ к GitHub отклонён: подключение не создано."
        : `GitHub вернул ошибку входа: ${denied}.`,
    );
  }

  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  const expected = readCookie(req, GITHUB_OAUTH_STATE_COOKIE) ?? "";

  if (!code) return back(origin, "GitHub не вернул код подтверждения: попробуйте войти ещё раз.");
  if (!state || !expected || state !== expected) {
    return back(origin, "Сессия входа устарела: нажмите «Войти через GitHub» ещё раз.");
  }

  const exchanged = await exchangeGithubOAuthCode(config, code, redirectUri);
  if (!exchanged.ok) return back(origin, exchanged.message);

  try {
    await connectGithub(user.id, exchanged.token, { source: "oauth", scopes: exchanged.scopes });
  } catch (error: unknown) {
    if (error instanceof Error) return back(origin, error.message || "GitHub не принял токен.");
    return githubErrorResponse(error);
  }

  return back(origin, null);
}
