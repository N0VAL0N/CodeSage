import { afterEach, describe, expect, it, vi } from "vitest";

import {
  GithubError,
  connectGithub,
  createGithubRepo,
  disconnectGithub,
  downloadGithubArtifact,
  enableGithubPages,
  getGithubRuns,
  getGithubStatus,
  listGithubRepos,
  pullFromGithub,
  pushToGithub,
  setGithubSecret,
} from "../github";

/**
 * GitHub-мост проверяется на подменённом `fetch`: реальный репозиторий в тестах
 * недоступен, а вся логика (порядок вызовов Git Data API, коды ошибок, что
 * токен уходит только в заголовке) видна и без сети.
 */

const TOKEN = "ghp_1234567890abcdefghijklmnop";
const USER = "user-github-bridge-test";

interface Call {
  url: string;
  method: string;
  body: unknown;
  auth: string | null;
}

type Reply = { status: number; body?: unknown; scopes?: string; zip?: string };

function mockGithub(route: (call: Call) => Reply | null): Call[] {
  const calls: Call[] = [];

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const call: Call = { url: String(input), method, body, auth: headers.Authorization ?? null };

    calls.push(call);

    const reply = route(call) ?? { status: 404, body: { message: "Not Found" } };

    // Настоящий Response: мост читает заголовок x-oauth-scopes и тело архива.
    if (reply.zip !== undefined) {
      return new Response(reply.zip, { status: reply.status });
    }

    const responseHeaders = new Headers();
    if (reply.scopes !== undefined) responseHeaders.set("x-oauth-scopes", reply.scopes);

    return new Response(JSON.stringify(reply.body ?? {}), {
      status: reply.status,
      headers: responseHeaders,
    });
  });

  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

async function connect(scopes?: string): Promise<void> {
  mockGithub((call) =>
    call.url.endsWith("/user") && call.method === "GET"
      ? { status: 200, body: { login: "octocat" }, ...(scopes === undefined ? {} : { scopes }) }
      : null,
  );
  await connectGithub(USER, TOKEN);
}

async function codeOf(action: () => Promise<unknown>): Promise<string> {
  try {
    await action();
  } catch (error: unknown) {
    if (error instanceof GithubError) return error.code;
    throw error;
  }
  throw new Error("ожидалась ошибка GithubError");
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await disconnectGithub(USER);
});

describe("подключение GitHub", () => {
  it("сохраняет токен в KV и наружу отдаёт только логин", async () => {
    const calls = mockGithub(() => ({ status: 200, body: { login: "octocat" } }));

    const result = await connectGithub(USER, TOKEN);
    expect(result).toEqual({ login: "octocat" });
    expect(calls[0]?.auth).toBe(`Bearer ${TOKEN}`);

    const status = await getGithubStatus(USER);
    expect(status).toEqual({ connected: true, login: "octocat", oauth: false, auth: "pat" });
    // Токен не может утечь в ответ статуса: там только логин.
    expect(JSON.stringify(status)).not.toContain(TOKEN);
  });

  it("мусорный токен отклоняется до запроса к GitHub", async () => {
    const calls = mockGithub(() => null);

    expect(await codeOf(() => connectGithub(USER, "ghp short"))).toBe("bad_token");
    expect(calls).toHaveLength(0);
  });

  it("отказ GitHub по токену — код unauthorized", async () => {
    mockGithub(() => ({ status: 401, body: { message: "Bad credentials" } }));

    expect(await codeOf(() => connectGithub(USER, TOKEN))).toBe("unauthorized");
  });

  it("отключение удаляет токен: push без подключения — not_connected", async () => {
    await connect();
    await disconnectGithub(USER);

    expect(await getGithubStatus(USER)).toEqual({ connected: false, login: null, oauth: false, auth: null });
    expect(
      await codeOf(() => pushToGithub(USER, { repo: "o/r", branch: "main", message: "", files: [] })),
    ).toBe("not_connected");
  });
});

describe("pushToGithub", () => {
  it("новую ветку создаёт от ветки по умолчанию и собирает точный снимок", async () => {
    await connect();

    const calls = mockGithub((call) => {
      if (call.url.endsWith("/repos/o/r")) {
        return { status: 200, body: { default_branch: "main", permissions: { push: true } } };
      }
      if (call.url.endsWith("/repos/o/r/git/ref/heads/feature%2Fx")) return { status: 404, body: {} };
      if (call.url.endsWith("/repos/o/r/git/ref/heads/main")) {
        return { status: 200, body: { object: { sha: "base123" } } };
      }
      if (call.url.endsWith("/git/blobs") && call.method === "POST") {
        const content = (call.body as { content: string }).content;
        return { status: 201, body: { sha: `blob-${content.length}` } };
      }
      if (call.url.endsWith("/git/trees") && call.method === "POST") {
        return { status: 201, body: { sha: "tree1" } };
      }
      if (call.url.endsWith("/git/commits") && call.method === "POST") {
        return { status: 201, body: { sha: "commit1" } };
      }
      if (call.url.endsWith("/git/refs") && call.method === "POST") {
        return { status: 201, body: { ref: "refs/heads/feature/x" } };
      }
      return null;
    });

    const result = await pushToGithub(USER, {
      repo: "https://github.com/o/r",
      branch: "refs/heads/feature/x",
      message: "Первый коммит",
      files: [
        { path: "src/index.ts", content: "console.log(1);" },
        { path: "README.md", content: "# Привет" },
        { path: ".env", content: "SECRET=1" },
      ],
    });

    expect(result).toMatchObject({
      owner: "o",
      repo: "r",
      branch: "feature/x",
      commitSha: "commit1",
      commitUrl: "https://github.com/o/r/commit/commit1",
      files: 2,
      created: true,
    });

    // Токен уходит только в заголовке Authorization и никогда — в теле или URL.
    expect(calls.every((call) => call.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(calls.some((call) => JSON.stringify(call.body ?? "").includes(TOKEN))).toBe(false);
    expect(calls.some((call) => call.url.includes(TOKEN))).toBe(false);

    // `.env` не уехал в репозиторий: blob-ов ровно на два файла.
    expect(calls.filter((call) => call.url.endsWith("/git/blobs"))).toHaveLength(2);

    const tree = calls.find((call) => call.url.endsWith("/git/trees"));
    expect(tree?.body).toEqual({
      tree: [
        { path: "src/index.ts", mode: "100644", type: "blob", sha: "blob-15" },
        { path: "README.md", mode: "100644", type: "blob", sha: "blob-8" },
      ],
    });

    const commit = calls.find((call) => call.url.endsWith("/git/commits"));
    expect(commit?.body).toEqual({ message: "Первый коммит", tree: "tree1", parents: ["base123"] });

    const ref = calls.find((call) => call.url.endsWith("/git/refs"));
    expect(ref?.body).toEqual({ ref: "refs/heads/feature/x", sha: "commit1" });
  });

  it("существующую ветку обновляет быстрой перемоткой по /git/refs", async () => {
    await connect();

    const calls = mockGithub((call) => {
      if (call.url.endsWith("/repos/o/r")) {
        return { status: 200, body: { default_branch: "main", permissions: { push: true } } };
      }
      // Чтение ветки — /git/ref/{ref}, обновление — только /git/refs/{ref}:
      // на PATCH по /git/ref GitHub отвечает 404 «Not Found».
      if (call.url.endsWith("/repos/o/r/git/ref/heads/main") && call.method === "GET") {
        return { status: 200, body: { object: { sha: "head123" } } };
      }
      if (call.url.endsWith("/repos/o/r/git/refs/heads/main") && call.method === "PATCH") {
        return { status: 200, body: { object: { sha: "commit1" } } };
      }
      if (call.url.endsWith("/git/blobs")) return { status: 201, body: { sha: "blob1" } };
      if (call.url.endsWith("/git/trees")) return { status: 201, body: { sha: "tree1" } };
      if (call.url.endsWith("/git/commits")) return { status: 201, body: { sha: "commit1" } };
      return null;
    });

    const result = await pushToGithub(USER, {
      repo: "o/r",
      branch: "main",
      message: "Обновление",
      files: [{ path: "src/index.ts", content: "x" }],
    });

    expect(result).toMatchObject({ branch: "main", commitSha: "commit1", created: false });

    const patches = calls.filter((call) => call.method === "PATCH");
    expect(patches).toHaveLength(1);
    expect(patches[0]?.url).toBe("https://api.github.com/repos/o/r/git/refs/heads/main");
    expect(patches[0]?.body).toEqual({ sha: "commit1", force: false });

    const commit = calls.find((call) => call.url.endsWith("/git/commits"));
    expect(commit?.body).toEqual({ message: "Обновление", tree: "tree1", parents: ["head123"] });
  });

  it("существующую ветку обновляет без force: ушедшая вперёд — conflict", async () => {
    await connect();

    const calls = mockGithub((call) => {
      if (call.url.endsWith("/repos/o/r")) return { status: 200, body: { default_branch: "main" } };
      if (call.url.endsWith("/repos/o/r/git/ref/heads/main") && call.method === "GET") {
        return { status: 200, body: { object: { sha: "head123" } } };
      }
      if (call.url.endsWith("/git/blobs")) return { status: 201, body: { sha: "blob1" } };
      if (call.url.endsWith("/git/trees")) return { status: 201, body: { sha: "tree1" } };
      if (call.url.endsWith("/git/commits")) return { status: 201, body: { sha: "commit1" } };
      if (call.url.endsWith("/git/refs/heads/main") && call.method === "PATCH") {
        return { status: 422, body: { message: "Update is not a fast forward" } };
      }
      return null;
    });

    expect(
      await codeOf(() =>
        pushToGithub(USER, {
          repo: "o/r",
          branch: "main",
          message: "",
          files: [{ path: "src/index.ts", content: "x" }],
        }),
      ),
    ).toBe("conflict");

    const patch = calls.find((call) => call.method === "PATCH");
    expect(patch?.body).toEqual({ sha: "commit1", force: false });
  });

  it("пустой снимок и переполнение лимитов ловятся до запроса", async () => {
    await connect();
    const calls = mockGithub(() => null);

    expect(
      await codeOf(() => pushToGithub(USER, { repo: "o/r", branch: "main", message: "", files: [] })),
    ).toBe("bad_files");
    expect(
      await codeOf(() =>
        pushToGithub(USER, {
          repo: "o/r",
          branch: "main",
          message: "",
          files: Array.from({ length: 401 }, (_, index) => ({ path: `src/f${index}.ts`, content: "x" })),
        }),
      ),
    ).toBe("too_big");

    expect(calls).toHaveLength(0);
  });

  it("плохой адрес и ветка — bad_repo и bad_branch", async () => {
    await connect();
    mockGithub(() => null);

    expect(
      await codeOf(() => pushToGithub(USER, { repo: "не репозиторий", branch: "main", message: "", files: [] })),
    ).toBe("bad_repo");
    expect(
      await codeOf(() =>
        pushToGithub(USER, {
          repo: "o/r",
          branch: "HEAD",
          message: "",
          files: [{ path: "a.ts", content: "x" }],
        }),
      ),
    ).toBe("bad_branch");
  });
});

describe("pullFromGithub", () => {
  it("забирает текст файлов ветки по умолчанию и не просит секреты и картинки", async () => {
    await connect();

    const text = Buffer.from("console.log('ok');", "utf8").toString("base64");
    const binary = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]).toString("base64");

    const calls = mockGithub((call) => {
      if (call.url.endsWith("/repos/o/r")) return { status: 200, body: { default_branch: "master" } };
      if (call.url.endsWith("/git/ref/heads/master")) {
        return { status: 200, body: { object: { sha: "head1" } } };
      }
      if (call.url.includes("/git/trees/master?recursive=1")) {
        return {
          status: 200,
          body: {
            truncated: false,
            tree: [
              { path: "src/app.js", type: "blob", sha: "b1" },
              { path: "logo.png", type: "blob", sha: "b2" },
              { path: "src", type: "tree", sha: "t1" },
              { path: ".env", type: "blob", sha: "b3" },
            ],
          },
        };
      }
      if (call.url.endsWith("/git/blobs/b1")) {
        return { status: 200, body: { encoding: "base64", content: text } };
      }
      if (call.url.endsWith("/git/blobs/b2")) {
        return { status: 200, body: { encoding: "base64", content: binary } };
      }
      return null;
    });

    const result = await pullFromGithub(USER, { repo: "o/r", branch: "" });

    expect(result.branch).toBe("master");
    expect(result.commitSha).toBe("head1");
    expect(result.files).toEqual([{ path: "src/app.js", content: "console.log('ok');" }]);
    // `.env` и картинки не запрашиваются вовсе — только текст форматов воркспейса.
    expect(calls.some((call) => call.url.endsWith("/git/blobs/b3"))).toBe(false);
  });

  it("нет ветки — not_found", async () => {
    await connect();
    mockGithub((call) => {
      if (call.url.endsWith("/repos/o/r")) return { status: 200, body: { default_branch: "main" } };
      return null;
    });

    expect(await codeOf(() => pullFromGithub(USER, { repo: "o/r", branch: "no-such" }))).toBe("not_found");
  });
});

describe("пустой репозиторий и право workflow", () => {
  it("409 «Git Repository is empty» — это «ветки ещё нет»: создаётся ветка без родителя", async () => {
    await connect();

    const calls = mockGithub((call) => {
      if (call.url.endsWith("/repos/o/new")) {
        return { status: 200, body: { default_branch: "main", permissions: { push: true } } };
      }
      // В пустом репозитории GitHub отвечает 409 и на саму ветку, и на базу.
      if (call.url.includes("/git/ref/heads/")) {
        return { status: 409, body: { message: "Git Repository is empty." } };
      }
      if (call.url.endsWith("/git/blobs")) return { status: 201, body: { sha: "blob1" } };
      if (call.url.endsWith("/git/trees")) return { status: 201, body: { sha: "tree1" } };
      if (call.url.endsWith("/git/commits")) return { status: 201, body: { sha: "commit1" } };
      if (call.url.endsWith("/git/refs") && call.method === "POST") return { status: 201, body: {} };
      return null;
    });

    const result = await pushToGithub(USER, {
      repo: "o/new",
      branch: "main",
      message: "Первый коммит",
      files: [{ path: "README.md", content: "# Привет" }],
    });

    expect(result.created).toBe(true);
    const commit = calls.find((call) => call.url.endsWith("/git/commits"));
    expect(commit?.body).toEqual({ message: "Первый коммит", tree: "tree1", parents: [] });
  });

  it("без scope workflow push с .github/workflows отклоняется до запросов к GitHub", async () => {
    await connect("repo");

    const calls = mockGithub(() => null);
    const code = await codeOf(() =>
      pushToGithub(USER, {
        repo: "o/r",
        branch: "main",
        message: "",
        files: [{ path: ".github/workflows/android.yml", content: "name: APK" }],
      }),
    );

    expect(code).toBe("workflow_scope");
    expect(calls).toHaveLength(0);
  });

  it("отказ GitHub про workflow в message тоже даёт код workflow_scope", async () => {
    // Заголовка x-oauth-scopes нет (fine-grained PAT): права проверяет сам GitHub.
    await connect();

    mockGithub((call) => {
      if (call.url.endsWith("/repos/o/r")) {
        return { status: 200, body: { default_branch: "main", permissions: { push: true } } };
      }
      if (call.url.endsWith("/git/ref/heads/main")) {
        return { status: 200, body: { object: { sha: "head1" } } };
      }
      if (call.url.endsWith("/git/blobs")) return { status: 201, body: { sha: "blob1" } };
      if (call.url.endsWith("/git/trees")) return { status: 201, body: { sha: "tree1" } };
      if (call.url.endsWith("/git/commits")) {
        return {
          status: 403,
          body: {
            message:
              "refusing to allow a Personal Access Token to create or update workflow `.github/workflows/ci.yml` without `workflow` scope",
          },
        };
      }
      return null;
    });

    expect(
      await codeOf(() =>
        pushToGithub(USER, {
          repo: "o/r",
          branch: "main",
          message: "",
          files: [{ path: ".github/workflows/ci.yml", content: "name: CI" }],
        }),
      ),
    ).toBe("workflow_scope");
  });
});

describe("createGithubRepo", () => {
  it("создаёт пустой приватный репозиторий и возвращает owner/repo", async () => {
    await connect();
    const calls = mockGithub((call) =>
      call.url.endsWith("/user/repos") && call.method === "POST"
        ? {
            status: 201,
            body: {
              full_name: "octocat/my-bot",
              html_url: "https://github.com/octocat/my-bot",
              default_branch: "main",
            },
          }
        : null,
    );

    const created = await createGithubRepo(USER, { name: " my-bot ", description: "мини-приложение" });

    expect(created).toEqual({
      fullName: "octocat/my-bot",
      url: "https://github.com/octocat/my-bot",
      defaultBranch: "main",
      private: true,
    });
    expect(calls[0]?.body).toEqual({
      name: "my-bot",
      description: "мини-приложение",
      private: true,
      auto_init: true,
      has_issues: true,
      has_wiki: false,
    });
  });

  it("мусорное имя отклоняется до запроса, занятое имя — conflict", async () => {
    await connect();
    const calls = mockGithub(() => ({ status: 422, body: { message: "name already exists" } }));

    expect(await codeOf(() => createGithubRepo(USER, { name: "мой бот" }))).toBe("bad_repo");
    expect(calls).toHaveLength(0);

    expect(await codeOf(() => createGithubRepo(USER, { name: "my-bot" }))).toBe("conflict");
  });
});

describe("setGithubSecret", () => {
  const PUBLIC_KEY = Buffer.alloc(32, 7).toString("base64");

  function mockSecretApi(putStatus = 201): Call[] {
    return mockGithub((call) => {
      if (call.url.endsWith("/repos/o/r/actions/secrets/public-key") && call.method === "GET") {
        return { status: 200, body: { key_id: "key-1", key: PUBLIC_KEY } };
      }
      if (call.url.endsWith("/repos/o/r/actions/secrets/BOT_TOKEN") && call.method === "PUT") {
        return { status: putStatus, body: {} };
      }
      return null;
    });
  }

  it("шифрует значение ключом репозитория: открытый текст не уходит в GitHub и в ответ", async () => {
    await connect("repo,workflow");
    const calls = mockSecretApi();

    const result = await setGithubSecret(USER, { repo: "o/r", name: "bot_token", value: "123456:ABC-DEF" });

    expect(result).toEqual({ repo: "o/r", name: "BOT_TOKEN", keyId: "key-1" });

    const put = calls.find((call) => call.method === "PUT");
    expect(put?.url).toContain("/repos/o/r/actions/secrets/BOT_TOKEN");
    const body = put?.body as { encrypted_value?: string; key_id?: string };
    expect(body.key_id).toBe("key-1");
    // Запечатанный текст — base64 и точно не само значение.
    expect(body.encrypted_value).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(body.encrypted_value).not.toContain("ABC-DEF");
    expect(JSON.stringify(result)).not.toContain("ABC-DEF");
  });

  it("без scope repo секрет не пишется: отказ до запроса к GitHub", async () => {
    await connect("workflow");
    const calls = mockGithub(() => null);

    expect(await codeOf(() => setGithubSecret(USER, { repo: "o/r", name: "BOT_TOKEN", value: "x" }))).toBe("forbidden");
    expect(calls).toHaveLength(0);
  });

  it("мусорное имя и пустое значение отклоняются до запроса", async () => {
    await connect("repo,workflow");
    const calls = mockGithub(() => null);

    expect(await codeOf(() => setGithubSecret(USER, { repo: "o/r", name: "мой токен", value: "x" }))).toBe("bad_name");
    expect(await codeOf(() => setGithubSecret(USER, { repo: "o/r", name: "GITHUB_TOKEN", value: "x" }))).toBe("bad_name");
    expect(await codeOf(() => setGithubSecret(USER, { repo: "o/r", name: "BOT_TOKEN", value: "" }))).toBe("bad_value");
    expect(calls).toHaveLength(0);
  });

  it("репозиторий без доступа — not_found, отказ GitHub на записи — forbidden", async () => {
    await connect("repo,workflow");

    mockGithub(() => ({ status: 404, body: { message: "Not Found" } }));
    expect(await codeOf(() => setGithubSecret(USER, { repo: "o/r", name: "BOT_TOKEN", value: "x" }))).toBe("not_found");

    mockSecretApi(403);
    expect(await codeOf(() => setGithubSecret(USER, { repo: "o/r", name: "BOT_TOKEN", value: "x" }))).toBe("forbidden");
  });
});

describe("enableGithubPages", () => {
  it("включает Pages в режиме GitHub Actions и возвращает адрес", async () => {
    await connect();
    const calls = mockGithub((call) => {
      if (call.url.endsWith("/repos/o/r/pages") && call.method === "GET") {
        return { status: 404, body: { message: "Not Found" } };
      }
      if (call.url.endsWith("/repos/o/r/pages") && call.method === "POST") {
        return {
          status: 201,
          body: { html_url: "https://o.github.io/r/", build_type: "workflow" },
        };
      }
      return null;
    });

    const result = await enableGithubPages(USER, { repo: "o/r" });

    expect(result).toEqual({
      url: "https://o.github.io/r/",
      created: true,
      buildType: "workflow",
      branch: null,
    });
    expect(calls.find((call) => call.method === "POST")?.body).toEqual({ build_type: "workflow" });
  });

  it("уже включённый Pages — не ошибка, ветка задаёт прямой источник", async () => {
    await connect();
    const calls = mockGithub((call) => {
      if (call.url.endsWith("/repos/o/r/pages") && call.method === "GET") {
        return {
          status: 200,
          body: { html_url: "https://o.github.io/r/", build_type: "legacy", source: { branch: "main" } },
        };
      }
      return null;
    });

    const result = await enableGithubPages(USER, { repo: "o/r", branch: "main" });

    expect(result.created).toBe(false);
    expect(result.buildType).toBe("branch");
    expect(result.branch).toBe("main");
    // Ни одного POST: страница уже была.
    expect(calls.some((call) => call.method === "POST")).toBe(false);
  });

  it("закрытый репозиторий на бесплатном тарифе — конфликт с понятным текстом", async () => {
    await connect();
    mockGithub((call) => {
      if (call.url.endsWith("/repos/o/r/pages") && call.method === "GET") return { status: 404, body: {} };
      if (call.url.endsWith("/repos/o/r/pages") && call.method === "POST") {
        return { status: 422, body: { message: "Private repositories are not supported" } };
      }
      return null;
    });

    expect(await codeOf(() => enableGithubPages(USER, { repo: "o/r" }))).toBe("conflict");
  });
});

describe("getGithubRuns, listGithubRepos и артефакт", () => {
  it("отдаёт свежий запуск, ссылку на артефакт через наш роут и адрес Pages", async () => {
    await connect();

    mockGithub((call) => {
      if (call.url.includes("/actions/runs?per_page=5&branch=main")) {
        return {
          status: 200,
          body: {
            workflow_runs: [
              {
                id: 7,
                name: "Android APK",
                display_title: "Сборка APK",
                status: "completed",
                conclusion: "success",
                html_url: "https://github.com/o/r/actions/runs/7",
                head_branch: "main",
                event: "push",
                created_at: "2026-12-27T10:00:00Z",
              },
            ],
          },
        };
      }
      if (call.url.endsWith("/actions/runs/7/artifacts")) {
        return {
          status: 200,
          body: [{ id: 42, name: "app-debug-apk", size_in_bytes: 2048, expired: false }],
        };
      }
      if (call.url.endsWith("/repos/o/r/pages")) {
        return { status: 200, body: { html_url: "https://o.github.io/r/" } };
      }
      return null;
    });

    const result = await getGithubRuns(USER, { repo: "o/r", branch: "main" });

    expect(result.pagesUrl).toBe("https://o.github.io/r/");
    expect(result.repoUrl).toBe("https://github.com/o/r");
    expect(result.runs).toHaveLength(1);
    expect(result.runs[0]).toMatchObject({
      id: 7,
      name: "Android APK",
      conclusion: "success",
      htmlUrl: "https://github.com/o/r/actions/runs/7",
    });
    // Ссылку на архив отдаёт наш роут: токен в браузер не уходит.
    expect(result.runs[0]?.artifacts).toEqual([
      {
        id: 42,
        name: "app-debug-apk",
        sizeBytes: 2048,
        expired: false,
        downloadUrl: "/api/github/artifact?repo=o%2Fr&run=7&artifact=42",
      },
    ]);
  });

  it("артефакт стримится как zip, истёкший — not_found", async () => {
    await connect();

    const calls = mockGithub((call) => {
      if (call.url.endsWith("/actions/runs/7/artifacts")) {
        return {
          status: 200,
          body: [
            { id: 42, name: "app-debug-apk", size_in_bytes: 2048, expired: false },
            { id: 43, name: "old-apk", size_in_bytes: 10, expired: true },
          ],
        };
      }
      if (call.url.endsWith("/actions/artifacts/42/zip")) {
        return { status: 200, zip: "PK-zip-bytes" };
      }
      return null;
    });

    const file = await downloadGithubArtifact(USER, { repo: "o/r", runId: 7 });

    expect(file.filename).toBe("app-debug-apk.zip");
    expect(file.contentType).toBe("application/zip");
    expect(file.body).not.toBeNull();
    expect(calls.find((call) => call.url.endsWith("/zip"))?.auth).toBe(`Bearer ${TOKEN}`);

    expect(await codeOf(() => downloadGithubArtifact(USER, { repo: "o/r", runId: 7, artifactId: 43 }))).toBe(
      "not_found",
    );
    expect(await codeOf(() => downloadGithubArtifact(USER, { repo: "o/r", runId: 0 }))).toBe("bad_repo");
  });

  it("список репозиториев разбирает массив ответа GitHub", async () => {
    await connect();

    mockGithub((call) =>
      call.url.includes("/user/repos?sort=pushed") && call.method === "GET"
        ? {
            status: 200,
            body: [
              {
                full_name: "octocat/my-bot",
                html_url: "https://github.com/octocat/my-bot",
                default_branch: "main",
                private: true,
                pushed_at: "2026-12-27T10:00:00Z",
              },
              { full_name: "" },
            ],
          }
        : null,
    );

    const repos = await listGithubRepos(USER);

    expect(repos).toEqual([
      {
        fullName: "octocat/my-bot",
        url: "https://github.com/octocat/my-bot",
        defaultBranch: "main",
        private: true,
        pushedAt: "2026-12-27T10:00:00Z",
      },
    ]);
  });
});
