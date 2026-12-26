import { afterEach, describe, expect, it, vi } from "vitest";

import { refreshProjectSkeleton } from "../skeleton-refresh";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("refreshProjectSkeleton", () => {
  it("отправляет актуальные файлы с тем же sessionId и возвращает свежий скелет", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
      void _url;
      void _init;
      return new Response(JSON.stringify({ success: true, skeletonText: "## src/App.tsx" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const skeleton = await refreshProjectSkeleton({
      sessionId: "session-123",
      files: ["src/App.tsx", "README.md", ".env"],
      readFile: async (path) => `content:${path}`,
      policyMd: "# Политика",
    });

    expect(skeleton).toBe("## src/App.tsx");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1];
    const body = JSON.parse(String(init?.body)) as {
      sessionId: string;
      files: Array<{ path: string; content: string }>;
      policyMd?: string;
    };
    expect(body.sessionId).toBe("session-123");
    expect(body.policyMd).toBe("# Политика");
    expect(body.files.map((file) => file.path)).toContain("src/App.tsx");
    // .env не покидает устройство и в анализ не уходит.
    expect(body.files.map((file) => file.path)).not.toContain(".env");
  });

  it("без файлов не делает запрос, а ошибка анализа не роняет агента", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 422 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      refreshProjectSkeleton({ sessionId: "s", files: [], readFile: async () => "" }),
    ).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(
      refreshProjectSkeleton({
        sessionId: "s",
        files: ["src/App.tsx"],
        readFile: async () => "export {}",
      }),
    ).resolves.toBeNull();
  });
});
