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

  it("разбирает таблицу с выравниванием и инлайн-разметкой", () => {
    const blocks = parseMarkdown(
      "| Шаг | Статус | Время |\n| :--- | :---: | ---: |\n| **Первый** | готово | `1s` |\n| Второй | в работе | 2 |",
    );

    expect(blocks).toEqual([
      {
        type: "table",
        headers: ["Шаг", "Статус", "Время"],
        align: ["left", "center", "right"],
        rows: [
          ["**Первый**", "готово", "`1s`"],
          ["Второй", "в работе", "2"],
        ],
      },
    ]);
  });

  it("не считает таблицей строку с | без разделителя и держит экранированный |", () => {
    expect(parseMarkdown("a | b\nпросто текст")).toEqual([
      { type: "paragraph", text: "a | b\nпросто текст" },
    ]);

    const blocks = parseMarkdown("| A | B |\n| --- | --- |\n| x \\| y | z |");
    expect(blocks[0]).toEqual({
      type: "table",
      headers: ["A", "B"],
      align: [null, null],
      rows: [["x | y", "z"]],
    });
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
