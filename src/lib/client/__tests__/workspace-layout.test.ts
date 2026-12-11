import { describe, it, expect, afterEach } from "vitest";

import {
  DEFAULT_LAYOUT,
  PANE_LIMITS,
  clampLayout,
  clampPaneWidth,
  getLayoutSnapshot,
  parseLayout,
  serializeLayout,
  setPaneWidth,
  subscribeLayout,
} from "../workspace-layout";

const unsubscribeAll: Array<() => void> = [];

afterEach(() => {
  while (unsubscribeAll.length > 0) unsubscribeAll.pop()?.();
  // Раскладка — модульный стор: возвращаем дефолт, чтобы тесты не влияли друг на друга.
  setPaneWidth("left", DEFAULT_LAYOUT.left);
  setPaneWidth("right", DEFAULT_LAYOUT.right);
});

describe("clampPaneWidth", () => {
  it("держит панель в пределах и округляет до целого", () => {
    expect(clampPaneWidth("left", 10)).toBe(PANE_LIMITS.left.min);
    expect(clampPaneWidth("left", 10_000)).toBe(PANE_LIMITS.left.max);
    expect(clampPaneWidth("right", 400.7)).toBe(401);
  });

  it("нечисловое значение заменяет дефолтом", () => {
    expect(clampPaneWidth("right", Number.NaN)).toBe(DEFAULT_LAYOUT.right);
    expect(clampPaneWidth("left", Number.POSITIVE_INFINITY)).toBe(DEFAULT_LAYOUT.left);
  });
});

describe("parseLayout / serializeLayout", () => {
  it("мусор и пустая строка дают дефолт", () => {
    expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout("")).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout("{не json")).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout("null")).toEqual(DEFAULT_LAYOUT);
  });

  it("частичный объект дополняется дефолтом и обрезается по пределам", () => {
    expect(clampLayout({ left: 300 })).toEqual({ left: 300, right: DEFAULT_LAYOUT.right });
    expect(clampLayout({ left: "300", right: 9_999 })).toEqual({
      left: DEFAULT_LAYOUT.left,
      right: PANE_LIMITS.right.max,
    });
  });

  it("сериализация переживает обратный разбор", () => {
    const layout = { left: 264, right: 512 };
    expect(parseLayout(serializeLayout(layout))).toEqual(layout);
  });
});

describe("стор раскладки", () => {
  it("обновляет панель и оповещает подписчиков", () => {
    const seen: number[] = [];
    unsubscribeAll.push(subscribeLayout(() => seen.push(getLayoutSnapshot().left)));

    setPaneWidth("left", 320);

    expect(getLayoutSnapshot().left).toBe(320);
    expect(seen).toEqual([320]);
  });

  it("не оповещает, если ширина не изменилась", () => {
    let calls = 0;
    unsubscribeAll.push(subscribeLayout(() => (calls += 1)));

    setPaneWidth("left", getLayoutSnapshot().left);

    expect(calls).toBe(0);
  });
});
