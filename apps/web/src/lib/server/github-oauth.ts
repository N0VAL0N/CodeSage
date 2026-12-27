/**
 * GitHub OAuth App: вход кнопкой вместо вставки PAT.
 *
 * Поток классический (authorization code): `/api/github/oauth/start` уводит на
 * GitHub со `state` в cookie, `/api/github/oauth/callback` меняет `code` на
 * токен и кладёт его в то же KV-хранилище, что и PAT (`connectGithub`). Дальше
 * push/pull/Pages работают одинаково — мост не знает, откуда взялся токен.
 *
 * Модуль не импортирует `github.ts`: иначе получился бы цикл (github.ts читает
 * отсюда `isGithubOAuthConfigured`). Ошибки обмена возвращаются значением.
 */

/** Права запроса: `repo` — чтение и запись репозиториев, `workflow` — файлы `.github/workflows/*`. */
export const GITHUB_OAUTH_SCOPES = "repo workflow";

const AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const TOKEN_URL = "https://github.com/login/oauth/access_token";

/** Cookie со `state` живёт только на время входа: пять минут и только под роуты OAuth. */
export const GITHUB_OAUTH_STATE_COOKIE = "codesage:github_oauth";
export const GITHUB_OAUTH_STATE_TTL_SEC = 300;
/** Cookie с последней ошибкой входа: её читает панель GitHub и сразу удаляет. */
export const GITHUB_OAUTH_ERROR_COOKIE = "codesage_github_oauth_error";

export interface GithubOAuthConfig {
  clientId: string;
  clientSecret: string;
}

export function readGithubOAuthConfig(): GithubOAuthConfig | null {
  const clientId = process.env.GITHUB_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;

  return { clientId, clientSecret };
}

export function isGithubOAuthConfigured(): boolean {
  return readGithubOAuthConfig() !== null;
}

/** Случайная строка для `state`: 128 бит, hex. */
export function newOAuthState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Адрес возврата. На Vercel за прокси `req.url` может быть внутренним, поэтому
 * берём `x-forwarded-host/proto`; `GITHUB_OAUTH_REDIRECT_URI` перекрывает всё —
 * он нужен, если OAuth App зарегистрирован на конкретный домен.
 */
export function githubOAuthRedirectUri(req: Request): string {
  const override = process.env.GITHUB_OAUTH_REDIRECT_URI?.trim();
  if (override) return override;

  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const origin = host ? `${proto ?? "https"}://${host}` : new URL(req.url).origin;

  return new URL("/api/github/oauth/callback", origin).toString();
}

/**
 * Адрес согласия на GitHub. `redirect_uri` обязан совпадать с тем, что указан в
 * настройках OAuth App: GitHub иначе отдаёт `redirect_uri_mismatch`.
 */
export function githubOAuthAuthorizeUrl(
  config: GithubOAuthConfig,
  state: string,
  redirectUri: string,
): string {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", GITHUB_OAUTH_SCOPES);
  url.searchParams.set("state", state);
  url.searchParams.set("allow_signup", "true");

  return url.toString();
}

export type OAuthExchangeResult =
  | { ok: true; token: string; scopes: string[] }
  | { ok: false; message: string };

/**
 * Обмен `code` на токен. GitHub отвечает JSON при `Accept: application/json`
 * (по умолчанию — form-urlencoded, разбирать его руками смысла нет).
 */
export async function exchangeGithubOAuthCode(
  config: GithubOAuthConfig,
  code: string,
  redirectUri: string,
): Promise<OAuthExchangeResult> {
  let response: Response;

  try {
    response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": "CodeSage",
      },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: redirectUri,
      }),
      cache: "no-store",
    });
  } catch {
    return { ok: false, message: "GitHub недоступен: не удалось обменять код на токен." };
  }

  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = await response.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      data = parsed as Record<string, unknown>;
    }
  } catch {
    // не-JSON ответ увидим по статусу ниже
  }

  const token = typeof data.access_token === "string" ? data.access_token : "";
  if (!response.ok || !token) {
    const reason =
      typeof data.error_description === "string"
        ? data.error_description
        : typeof data.error === "string"
          ? data.error
          : `HTTP ${response.status}`;
    return { ok: false, message: `GitHub не выдал токен: ${reason}.` };
  }

  return { ok: true, token, scopes: parseOAuthScopes(data.scope) };
}

/** `"repo workflow"` → `["repo", "workflow"]`; пустая строка — пустой список. */
export function parseOAuthScopes(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  return raw.split(/[,\s]+/).filter(Boolean);
}
