import { describe, expect, it } from "vitest";

import { styleSwitchHref } from "../style-switch";

describe("styleSwitchHref", () => {
  it("ведёт с основного лендинга на парную страницу альтернативного", () => {
    expect(styleSwitchHref("/", "classic")).toBe("/landing");
    expect(styleSwitchHref("/pricing", "classic")).toBe("/landing/pricing");
    expect(styleSwitchHref("/how-it-works", "classic")).toBe("/landing/how-it-works");
  });

  it("возвращает с альтернативного лендинга на основной", () => {
    expect(styleSwitchHref("/landing", "alt")).toBe("/");
    expect(styleSwitchHref("/landing/pricing", "alt")).toBe("/pricing");
    expect(styleSwitchHref("/landing/universities", "alt")).toBe("/business");
  });

  it("не ломается на хвостовом слеше и неизвестном маршруте", () => {
    expect(styleSwitchHref("/pricing/", "classic")).toBe("/landing/pricing");
    expect(styleSwitchHref("/unknown", "classic")).toBe("/landing");
    expect(styleSwitchHref("/landing/unknown", "alt")).toBe("/");
  });
});
