import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearProjectGithubLink,
  fetchGithubLinks,
  onProjectGithubLink,
  readProjectGithubLink,
  rememberProjectGithubLink,
  saveGithubLinkRemote,
  takePendingProjectGithubLink,
  writeProjectGithubLink,
  type ProjectGithubLinkEvent,
} from "../github-links";

/** localStorage-заглушка: привязка проекта лежит под ключом с его sessionId. */
function memoryStorage(): { store: Map<string, string>; api: Storage } {
  const store = new Map<string, string>();
  const api = {
    getLength: () => store.size,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  } as unknown as Storage;

  return { store, api };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("привязка проекта к репозиторию в localStorage", () => {
  it("пишется, читается и очищается по проекту, не задевая соседний", () => {
    const { store, api } = memoryStorage();
    vi.stubGlobal("window", { localStorage: api });

    writeProjectGithubLink("s-1", { repo: "octocat/my-bot", branch: "dev" });
    writeProjectGithubLink("s-2", { repo: "octocat/other", branch: "main" });

    expect(readProjectGithubLink("s-1")).toEqual({ repo: "octocat/my-bot", branch: "dev" });
    expect(store.get("codesage:github-link:s-1")).toContain("octocat/my-bot");

    clearProjectGithubLink("s-1");
    expect(readProjectGithubLink("s-1")).toBeNull();
    expect(readProjectGithubLink("s-2")).toEqual({ repo: "octocat/other", branch: "main" });
  });

  it("мусор в хранилище и отсутствие ветки не роняют чтение", () => {
    const { api } = memoryStorage();
    vi.stubGlobal("window", { localStorage: api });
    api.setItem("codesage:github-link:broken", "{не json");
    api.setItem("codesage:github-link:no-branch", JSON.stringify({ repo: "octocat/my-bot" }));

    expect(readProjectGithubLink("broken")).toBeNull();
    expect(readProjectGithubLink("no-branch")).toEqual({ repo: "octocat/my-bot", branch: "main" });
    expect(readProjectGithubLink("missing")).toBeNull();
  });
});

describe("живая привязка от агента", () => {
  /** Окно с событиями: панель «Изменения» слушает их, а не перезагружает страницу. */
  function eventsWindow(api: Storage): EventTarget {
    const target = new EventTarget();
    vi.stubGlobal("window", {
      localStorage: api,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
    });
    return target;
  }

  it("пишет привязку в localStorage, на сервер и шлёт событие слушателю", async () => {
    const { store, api } = memoryStorage();
    eventsWindow(api);
    const sent: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        sent.push(String(url));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    const received: ProjectGithubLinkEvent[] = [];
    const unsubscribe = onProjectGithubLink((event) => received.push(event));

    rememberProjectGithubLink("s-1", { repo: "octocat/my-bot", branch: "dev" });
    unsubscribe();

    expect(readProjectGithubLink("s-1")).toEqual({ repo: "octocat/my-bot", branch: "dev" });
    expect(store.get("codesage:github-link:s-1")).toContain("octocat/my-bot");
    expect(received).toEqual([{ sessionId: "s-1", repo: "octocat/my-bot", branch: "dev" }]);
    expect(sent.some((url) => url.includes("/api/github/links"))).toBe(true);
  });

  it("необработанная привязка отдаётся один раз и только своему проекту", () => {
    const { api } = memoryStorage();
    eventsWindow(api);

    rememberProjectGithubLink("s-1", { repo: "octocat/my-bot", branch: "main" });

    expect(takePendingProjectGithubLink("s-2")).toBeNull();
    expect(takePendingProjectGithubLink("s-1")).toEqual({ repo: "octocat/my-bot", branch: "main" });
    expect(takePendingProjectGithubLink("s-1")).toBeNull();
  });

  it("пустой репозиторий не привязывается и события не шлёт", () => {
    const { api } = memoryStorage();
    eventsWindow(api);
    const onEvent = vi.fn();
    const unsubscribe = onProjectGithubLink(onEvent);

    rememberProjectGithubLink("s-1", { repo: "   ", branch: "main" });
    unsubscribe();

    expect(onEvent).not.toHaveBeenCalled();
    expect(readProjectGithubLink("s-1")).toBeNull();
  });
});

describe("привязки с сервера", () => {
  it("список с сервера превращается в карту sessionId → repo+branch", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            links: [
              { sessionId: "s-1", repo: "octocat/my-bot", branch: "dev", updatedAt: "2026-01-01T00:00:00.000Z" },
              { sessionId: "s-2", repo: "octocat/other", updatedAt: "2026-01-01T00:00:00.000Z" },
              { sessionId: 42, repo: "octocat/bad" },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    expect(await fetchGithubLinks()).toEqual({
      "s-1": { repo: "octocat/my-bot", branch: "dev" },
      "s-2": { repo: "octocat/other", branch: "main" },
    });
  });

  it("без сети и при ошибке сервера — пустая карта, а не исключение", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Нужен вход" }), { status: 401 })),
    );
    expect(await fetchGithubLinks()).toEqual({});

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("сеть недоступна");
      }),
    );
    expect(await fetchGithubLinks()).toEqual({});
    expect(await saveGithubLinkRemote("s-1", { repo: "octocat/my-bot", branch: "main" })).toBe(false);
  });
});
