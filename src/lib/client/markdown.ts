/**
 * Минимальный безопасный markdown для ответов агента и наставника.
 *
 * Нужны только те элементы, которые реально приходят в чат: абзацы, заголовки,
 * списки, цитаты, блоки кода, **жирный**, *курсив*, `код` и ссылки. HTML не
 * интерпретируется вовсе — React рисует строки текстом, поэтому XSS через ответ
 * модели невозможен.
 */

export type MarkdownInline =
  | { type: "text"; text: string }
  | { type: "strong"; children: MarkdownInline[] }
  | { type: "em"; children: MarkdownInline[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string; children: MarkdownInline[] };

export type MarkdownBlock =
  | { type: "paragraph"; text: string }
  | { type: "heading"; level: number; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "code"; language: string | null; code: string }
  | { type: "quote"; text: string };

const SAFE_HREF = /^(https?:\/\/|mailto:|#|\/)/i;

const LIST_MARKER = /^\s*(?:[-*+]|\d+[.)])\s+/;
const ORDERED_MARKER = /^\s*\d+[.)]\s+/;
const FENCE = /^\s*```/;

/** Разбирает инлайн-разметку внутри абзаца/пункта списка. */
export function parseInline(source: string): MarkdownInline[] {
  const nodes: MarkdownInline[] = [];
  let buffer = "";

  const flush = () => {
    if (buffer.length > 0) {
      nodes.push({ type: "text", text: buffer });
      buffer = "";
    }
  };

  let index = 0;
  while (index < source.length) {
    const char = source[index];

    if (char === "`") {
      const end = source.indexOf("`", index + 1);
      if (end > index + 1) {
        flush();
        nodes.push({ type: "code", text: source.slice(index + 1, end) });
        index = end + 1;
        continue;
      }
    }

    if (source.startsWith("**", index) || source.startsWith("__", index)) {
      const marker = source.slice(index, index + 2);
      const end = source.indexOf(marker, index + 2);
      if (end > index + 2) {
        const inner = source.slice(index + 2, end);
        if (inner.trim().length > 0) {
          flush();
          nodes.push({ type: "strong", children: parseInline(inner) });
          index = end + 2;
          continue;
        }
      }
    }

    if (
      char === "*" &&
      source[index + 1] !== "*" &&
      source[index + 1] !== " " &&
      source[index + 1] !== "\n"
    ) {
      const end = source.indexOf("*", index + 1);
      if (end > index + 1 && source[end - 1] !== " ") {
        flush();
        nodes.push({ type: "em", children: parseInline(source.slice(index + 1, end)) });
        index = end + 1;
        continue;
      }
    }

    if (char === "[") {
      const close = source.indexOf("]", index + 1);
      const openParen = close !== -1 && source[close + 1] === "(" ? close + 1 : -1;
      const closeParen = openParen !== -1 ? source.indexOf(")", openParen + 1) : -1;

      if (close !== -1 && closeParen !== -1) {
        const label = source.slice(index + 1, close);
        const href = source.slice(openParen + 1, closeParen).trim();
        if (label.length > 0 && SAFE_HREF.test(href)) {
          flush();
          nodes.push({ type: "link", href, children: parseInline(label) });
          index = closeParen + 1;
          continue;
        }
      }
    }

    buffer += char;
    index += 1;
  }

  flush();
  return nodes;
}

function isOrderedList(line: string): boolean {
  return ORDERED_MARKER.test(line);
}

function isListLine(line: string): boolean {
  return LIST_MARKER.test(line);
}

/** Разбирает текст ответа на блоки. Незакрытый ``` при стриме — тоже код. */
export function parseMarkdown(source: string): MarkdownBlock[] {
  const normalized = source.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (line.trim().length === 0) {
      index += 1;
      continue;
    }

    if (FENCE.test(line)) {
      const language = line.trim().slice(3).trim() || null;
      const code: string[] = [];
      index += 1;

      while (index < lines.length && !FENCE.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;

      blocks.push({ type: "code", language, code: code.join("\n") });
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2].trim() });
      index += 1;
      continue;
    }

    if (/^\s*>/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^\s*>/.test(lines[index])) {
        quote.push(lines[index].replace(/^\s*>\s?/, ""));
        index += 1;
      }
      blocks.push({ type: "quote", text: quote.join("\n") });
      continue;
    }

    if (isListLine(line)) {
      const ordered = isOrderedList(line);
      const items: string[] = [];

      while (index < lines.length && isListLine(lines[index]) && isOrderedList(lines[index]) === ordered) {
        items.push(lines[index].replace(LIST_MARKER, "").trim());
        index += 1;
      }

      blocks.push({ type: "list", ordered, items });
      continue;
    }

    const paragraph: string[] = [];
    while (
      index < lines.length &&
      lines[index].trim().length > 0 &&
      !FENCE.test(lines[index]) &&
      !/^(#{1,6})\s+/.test(lines[index]) &&
      !/^\s*>/.test(lines[index]) &&
      !isListLine(lines[index])
    ) {
      paragraph.push(lines[index]);
      index += 1;
    }

    blocks.push({ type: "paragraph", text: paragraph.join("\n") });
  }

  return blocks;
}
