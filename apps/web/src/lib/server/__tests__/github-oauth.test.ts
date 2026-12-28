import { afterEach, describe, expect, it, vi } from "vitest";

import {
  GITHUB_OAUTH_SCOPES,
  exchangeGithubOAuthCode,
  githubOAuthAuthorizeUrl,
  githubOAuthRedirectUri,
  isGithubOAuthConfigured,
  newOAuthState,
  parseOAuthScopes,
  readGithubOAuthConfig,
} from "../github-oauth";

/**
 * OAuth-модуль проверяется без сети: адрес согласия собирается локально, обмен
 * кода — на подменённом `fetch`, а адрес возврата зависит от заголовков прокси.
 */

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function withEnv(): void {
  vi.stubEnv("GITHUB_OAUTH_CLIENT_ID", "client-id");
  vi.stubEnv("GITHUB_OAUTH_CLIENT_SECRET", "client-secret");
}

describe("конфигурация GitHub OAuth", () => {
  it("без переменных окружения вход кнопкой выключен", () => {
    vi.stubEnv("GITHUB_OAUTH_CLIENT_ID", "");
    vi.stubEnv("GITHUB_OAUTH_CLIENT_SECRET", "");

    expect(readGithubOAuthConfig()).toBeNull();
    expect(isGithubOAuthConfigured()).toBe(false);
  });

  it("пара client id/secret включает вход", () => {
    withEnv();

    expect(readGithubOAuthConfig()).toEqual({ clientId: "client-id", clientSecret: "client-secret" });
    expect(isGithubOAuthConfigured()).toBe(true);
  });

  it("адрес согласия просит repo и workflow и несёт state", () => {
    const url = new URL(
      githubOAuthAuthorizeUrl(
        { clientId: "client-id", clientSecret: "secret" },
        "state-123",
        "https://codesage.example/api/github/oauth/callback",
      ),
    );

    expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe("client-id");
    expect(url.searchParams.get("scope")).toBe(GITHUB_OAUTH_SCOPES);
    expect(url.searchParams.get("redirect_uri")).toBe("https://codesage.example/api/github/oauth/callback");
    expect(url.searchParams.get("state")).toBe("state-123");
    // Секрета в адресе быть не может: он остаётся на сервере.
    expect(url.toString()).not.toContain("secret");
  });

  it("запрос прав покрывает секреты Actions: repo обязателен, workflow — для файлов workflow", () => {
    // Отдельного scope «secrets» у OAuth App и классического PAT нет: секреты Actions
    // пишутся только со scope repo (GitHub Docs: «OAuth tokens and personal access
    // tokens (classic) need the repo scope to use this endpoint»), а `.github/workflows/*`
    // — только с workflow. Если убрать repo из запроса, форма «Записать секрет» и
    // инструмент github_set_secret начнут отказывать с 403.
    expect(GITHUB_OAUTH_SCOPES.split(/\s+/)).toEqual(["repo", "workflow"]);
  });

  it("state случаен и каждый раз новый", () => {
    const first = newOAuthState();
    const second = newOAuthState();

    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(second).toMatch(/^[0-9a-f]{32}$/);
    expect(first).not.toBe(second);
  });
});

describe("адрес возврата", () => {
  it("учитывает x-forwarded-host и x-forwarded-proto за прокси", () => {
    vi.stubEnv("GITHUB_OAUTH_REDIRECT_URI", "");

    const req = new Request("http://internal:3000/api/github/oauth/start", {
      headers: { "x-forwarded-host": "codesage.example", "x-forwarded-proto": "https" },
    });

    expect(githubOAuthRedirectUri(req)).toBe("https://codesage.example/api/github/oauth/callback");
  });

  it("без прокси берёт origin запроса, а env перекрывает всё", () => {
    vi.stubEnv("GITHUB_OAUTH_REDIRECT_URI", "");

    const local = new Request("http://localhost:3000/api/github/oauth/start");
    expect(githubOAuthRedirectUri(local)).toBe("http://localhost:3000/api/github/oauth/callback");

    vi.stubEnv("GITHUB_OAUTH_REDIRECT_URI", "https://fixed.example/api/github/oauth/callback");
    expect(githubOAuthRedirectUri(local)).toBe("https://fixed.example/api/github/oauth/callback");
  });
});

describe("обмен кода на токен", () => {
  it("отдаёт токен и разобранные права", async () => {
    const bodies: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        void input;
        bodies.push(String(init?.body));
        return new Response(JSON.stringify({ access_token: "gho_token", scope: "repo, workflow" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    const result = await exchangeGithubOAuthCode(
      { clientId: "client-id", clientSecret: "client-secret" },
      "code-1",
      "https://codesage.example/api/github/oauth/callback",
    );

    expect(result).toEqual({ ok: true, token: "gho_token", scopes: ["repo", "workflow"] });
    expect(JSON.parse(bodies[0] ?? "{}")).toMatchObject({ client_id: "client-id", code: "code-1" });
  });

  it("ошибку GitHub возвращает текстом, а не исключением", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ error: "bad_verification_code", error_description: "The code passed is incorrect" }),
            { status: 200 },
          ),
      ),
    );

    const result = await exchangeGithubOAuthCode(
      { clientId: "client-id", clientSecret: "client-secret" },
      "wrong",
      "https://codesage.example/api/github/oauth/callback",
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("The code passed is incorrect");
  });

  it("сеть недоступна — тоже понятное значение", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );

    const result = await exchangeGithubOAuthCode(
      { clientId: "client-id", clientSecret: "client-secret" },
      "code-1",
      "https://codesage.example/api/github/oauth/callback",
    );

    expect(result.ok).toBe(false);
  });

  it("parseOAuthScopes терпим к пустому и нестроковому значению", () => {
    expect(parseOAuthScopes("repo workflow")).toEqual(["repo", "workflow"]);
    expect(parseOAuthScopes("")).toEqual([]);
    expect(parseOAuthScopes(undefined)).toEqual([]);
    expect(parseOAuthScopes(42)).toEqual([]);
  });
});
