import { afterEach, describe, expect, it, vi } from "vitest";

import {
  GithubError,
  connectGithub,
  disconnectGithub,
  getGithubStatus,
  pushToGithub,
  pullFromGithub,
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

type Reply = { status: number; body?: unknown };

function mockGithub(route: (call: Call) => Reply | null): Call[] {
  const calls: Call[] = [];

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const call: Call = { url: String(input), method, body, auth: headers.Authorization ?? null };

    calls.push(call);

    const reply = route(call) ?? { status: 404, body: { message: "Not Found" } };
    return { status: reply.status, json: async () => reply.body ?? {} } as unknown as Response;
  });

  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

async function connect(): Promise<void> {
  mockGithub((call) =>
    call.url.endsWith("/user") && call.method === "GET"
      ? { status: 200, body: { login: "octocat" } }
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
    expect(status).toEqual({ connected: true, login: "octocat" });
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

    expect(await getGithubStatus(USER)).toEqual({ connected: false, login: null });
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
      if (call.method === "PATCH") return { status: 422, body: { message: "Update is not a fast forward" } };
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
