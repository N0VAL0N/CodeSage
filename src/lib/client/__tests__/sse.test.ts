import { describe, expect, it } from "vitest";

import { drainSse, parseSseBlock } from "../sse";

describe("parseSseBlock", () => {
  it("читает имя события и данные", () => {
    expect(parseSseBlock('event: message\ndata: {"text":"привет"}')).toEqual({
      event: "message",
      data: '{"text":"привет"}',
    });
  });

  it("использует message по умолчанию", () => {
    expect(parseSseBlock("data: ping")).toEqual({ event: "message", data: "ping" });
  });

  it("склеивает несколько строк data", () => {
    expect(parseSseBlock("data: a\ndata: b")).toEqual({ event: "message", data: "a\nb" });
  });

  it("игнорирует комментарии keep-alive", () => {
    expect(parseSseBlock(": keep-alive")).toBeNull();
  });
});

describe("drainSse", () => {
  it("возвращает только завершённые события и хвост", () => {
    const { events, rest } = drainSse('event: message\ndata: {"text":"a"}\n\nevent: message\ndata: {"te');

    expect(events).toHaveLength(1);
    expect(JSON.parse(events[0].data)).toEqual({ text: "a" });
    expect(rest).toBe('event: message\ndata: {"te');
  });

  it("понимает CRLF-разделители", () => {
    const { events, rest } = drainSse("event: done\r\ndata: {}\r\n\r\n");

    expect(events).toEqual([{ event: "done", data: "{}" }]);
    expect(rest).toBe("");
  });

  it("на пустом буфере не падает", () => {
    expect(drainSse("")).toEqual({ events: [], rest: "" });
  });
});
