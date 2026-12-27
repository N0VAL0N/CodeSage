import { NextResponse } from "next/server";

import { getSessionUser } from "@/lib/server/auth";
import {
  GITHUB_OAUTH_STATE_COOKIE,
  GITHUB_OAUTH_STATE_TTL_SEC,
  githubOAuthAuthorizeUrl,
  githubOAuthRedirectUri,
  newOAuthState,
  readGithubOAuthConfig,
} from "@/lib/server/github-oauth";

/**
 * Вход через GitHub: уводит на страницу согласия OAuth App.
 *
 * `state` кладём в HttpOnly-cookie (SameSite=Lax, только под `/api/github/oauth`)
 * и сверяем в callback: чужой сайт не сможет подсунуть свой код. Без настроенных
 * `GITHUB_OAUTH_CLIENT_ID/SECRET` роут честно отвечает 503 — панель тогда
 * предлагает PAT.
 */
export async function GET(req: Request) {
  const config = readGithubOAuthConfig();
  if (!config) {
    return NextResponse.json(
      {
        error:
          "Вход через GitHub не настроен: задайте GITHUB_OAUTH_CLIENT_ID и GITHUB_OAUTH_CLIENT_SECRET на сервере.",
        code: "oauth_not_configured",
      },
      { status: 503 },
    );
  }

  const url = new URL(req.url);
  const user = await getSessionUser(req);
  if (!user) {
    // Токен привязан к аккаунту CodeSage: без входа подключать нечего.
    return NextResponse.redirect(new URL("/login", url.origin));
  }

  const state = newOAuthState();
  const response = NextResponse.redirect(
    githubOAuthAuthorizeUrl(config, state, githubOAuthRedirectUri(req)),
  );
  response.cookies.set(GITHUB_OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: url.protocol === "https:",
    path: "/api/github/oauth",
    maxAge: GITHUB_OAUTH_STATE_TTL_SEC,
  });

  return response;
}
