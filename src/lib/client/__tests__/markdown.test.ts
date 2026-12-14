import { describe, expect, it } from "vitest";

import { parseInline, parseMarkdown } from "../markdown";

describe("parseMarkdown", () => {
  it("разбирает жирный текст, инлайн-код и списки", () => {
    const blocks = parseMarkdown("Готово: **важно** и `npm test`.\n\n- первый\n- второй");

    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toEqual({ type: "paragraph", text: "Готово: **важно** и `npm test`." });
    expect(blocks[1]).toEqual({ type: "list", ordered: false, items: ["первый", "второй"] });

    const inline = parseInline("Готово: **важно** и `npm test`.");
    expect(inline).toEqual([
      { type: "text", text: "Готово: " },
      { type: "strong", children: [{ type: "text", text: "важно" }] },
      { type: "text", text: " и " },
      { type: "code", text: "npm test" },
      { type: "text", text: "." },
    ]);
  });

  it("выделяет блок кода и не теряет незакрытый забор при стриме", () => {
    const closed = parseMarkdown("Пример:\n```ts\nconst x = 1;\n```\nГотово.");
    expect(closed).toEqual([
      { type: "paragraph", text: "Пример:" },
      { type: "code", language: "ts", code: "const x = 1;" },
      { type: "paragraph", text: "Готово." },
    ]);

    const streaming = parseMarkdown("```ts\nconst x = 1;");
    expect(streaming).toEqual([{ type: "code", language: "ts", code: "const x = 1;" }]);
  });

  it("поддерживает нумерованные списки и безопасные ссылки", () => {
    expect(parseMarkdown("1. раз\n2. два")[0]).toEqual({
      type: "list",
      ordered: true,
      items: ["раз", "два"],
    });

    const safe = parseInline("[док](https://example.com)");
    expect(safe).toEqual([
      {
        type: "link",
        href: "https://example.com",
        children: [{ type: "text", text: "док" }],
      },
    ]);

    const unsafe = parseInline("[зло](javascript:alert(1))");
    expect(unsafe).toEqual([{ type: "text", text: "[зло](javascript:alert(1))" }]);
  });
});
