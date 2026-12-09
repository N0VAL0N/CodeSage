import { describe, expect, it } from "vitest";

import {
  addUsage,
  cacheHitRate,
  emptyUsage,
  estimateCostUsd,
  formatPercent,
  formatTokens,
  formatUsd,
  normalizeUsage,
} from "../usage";

describe("normalizeUsage", () => {
  it("досчитывает cache miss, если провайдер его не прислал", () => {
    expect(
      normalizeUsage({ promptTokens: 291, completionTokens: 739, cacheHitTokens: 128 }),
    ).toEqual({
      promptTokens: 291,
      completionTokens: 739,
      cacheHitTokens: 128,
      cacheMissTokens: 163,
    });
  });

  it("не уходит в минус при странных данных", () => {
    expect(normalizeUsage({ promptTokens: 10, cacheHitTokens: 50 }).cacheMissTokens).toBe(0);
  });

  it("возвращает нули на пустом входе", () => {
    expect(normalizeUsage(null)).toEqual(emptyUsage());
  });
});

describe("cacheHitRate", () => {
  it("считает долю кэша от входа", () => {
    expect(
      cacheHitRate({ promptTokens: 291, completionTokens: 0, cacheHitTokens: 128, cacheMissTokens: 163 }),
    ).toBeCloseTo(128 / 291, 5);
  });

  it("не делит на ноль", () => {
    expect(cacheHitRate(emptyUsage())).toBe(0);
  });
});

describe("addUsage", () => {
  it("складывает без мутации исходных объектов", () => {
    const total = emptyUsage();
    const next = { promptTokens: 10, completionTokens: 5, cacheHitTokens: 4, cacheMissTokens: 6 };
    const sum = addUsage(total, next);

    expect(sum).toEqual({ promptTokens: 10, completionTokens: 5, cacheHitTokens: 4, cacheMissTokens: 6 });
    expect(total.promptTokens).toBe(0);
  });
});

describe("estimateCostUsd", () => {
  it("считает по цене off-peak", () => {
    const cost = estimateCostUsd({
      promptTokens: 1_000_000,
      completionTokens: 0,
      cacheHitTokens: 1_000_000,
      cacheMissTokens: 0,
    });

    expect(cost).toBeCloseTo(0.003, 6);
  });

  it("дороже, когда кэш промахнулся", () => {
    const miss = estimateCostUsd({
      promptTokens: 1_000_000,
      completionTokens: 0,
      cacheHitTokens: 0,
      cacheMissTokens: 1_000_000,
    });
    const hit = estimateCostUsd({
      promptTokens: 1_000_000,
      completionTokens: 0,
      cacheHitTokens: 1_000_000,
      cacheMissTokens: 0,
    });

    expect(miss).toBeGreaterThan(hit);
    expect(miss).toBeCloseTo(0.15, 6);
  });
});

describe("форматтеры", () => {
  it("сокращает токены", () => {
    expect(formatTokens(999)).toBe("999");
    expect(formatTokens(1_500)).toBe("1.5k");
    expect(formatTokens(2_400_000)).toBe("2.4M");
  });

  it("печатает проценты и мелкие суммы", () => {
    expect(formatPercent(0.4412)).toBe("44%");
    expect(formatUsd(0)).toBe("$0");
    expect(formatUsd(0.0004123)).toBe("$0.00041");
  });
});
