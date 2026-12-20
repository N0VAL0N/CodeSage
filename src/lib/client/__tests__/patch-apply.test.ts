import { describe, it, expect } from "vitest";

import { applyPatchEntry, type PatchTarget } from "../patch-apply";

/** Песочница-заглушка: те же методы, что у движка, но без wasm. */
function createTarget(files: Record<string, string>): PatchTarget & { files: Record<string, string> } {
  return {
    files,
    readFile: async (path: string) => files[path] ?? "",
    writeFile: async (path: string, content: string) => {
      files[path] = content;
    },
  };
}

describe("applyPatchEntry", () => {
  it("заменяет SEARCH-блок в существующем файле", async () => {
    const target = createTarget({ "src/App.tsx": "const count = 0;" });

    const outcome = await applyPatchEntry(target, "src/App.tsx", {
      search: "const count = 0;",
      replace: "const count = 1;",
      explanation: "",
    });

    expect(outcome).toEqual({ ok: true });
    expect(target.files["src/App.tsx"]).toBe("const count = 1;");
  });

  it("создаёт файл, если SEARCH пустой", async () => {
    const target = createTarget({});

    const outcome = await applyPatchEntry(target, "src/New.tsx", {
      search: "",
      replace: "export const value = 1;",
      explanation: "",
    });

    expect(outcome).toEqual({ ok: true });
    expect(target.files["src/New.tsx"]).toBe("export const value = 1;");
  });

  it("возвращает ошибку, а не падает, если блок не найден", async () => {
    const target = createTarget({ "src/App.tsx": "другой код" });

    const outcome = await applyPatchEntry(target, "src/App.tsx", {
      search: "const count = 0;",
      replace: "const count = 1;",
      explanation: "",
    });

    expect(outcome.ok).toBe(false);
    expect(outcome.error).toContain("src/App.tsx");
    expect(target.files["src/App.tsx"]).toBe("другой код");
  });

  it("не перезаписывает непустой файл пустым SEARCH", async () => {
    const target = createTarget({ "src/App.tsx": "существующий код" });

    const outcome = await applyPatchEntry(target, "src/App.tsx", {
      search: "",
      replace: "новый код",
      explanation: "",
    });

    expect(outcome.ok).toBe(false);
    expect(target.files["src/App.tsx"]).toBe("существующий код");
  });

  it("возвращает search_too_large для SEARCH длиннее 20 строк", async () => {
    const oversized = Array.from({ length: 21 }, (_, index) => `line ${index + 1}`).join("\n");
    const target = createTarget({ "src/App.tsx": oversized });

    const outcome = await applyPatchEntry(target, "src/App.tsx", {
      search: oversized,
      replace: "short",
      explanation: "",
    });

    expect(outcome.ok).toBe(false);
    expect(outcome.error).toContain("search_too_large");
    expect(target.files["src/App.tsx"]).toBe(oversized);
  });
});
