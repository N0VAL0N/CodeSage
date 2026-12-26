export interface Usage {
  promptTokens: number;
  completionTokens: number;
  cacheHitTokens: number;
  cacheMissTokens: number;
}

/**
 * Цены DeepSeek off-peak, $ за 1M токенов (Plan.md §3):
 * cache hit / cache miss / output. На peak умножать на 2.
 */
export const DEEPSEEK_PRICING = {
  cacheHit: 0.003,
  cacheMiss: 0.15,
  output: 0.6,
} as const;

export const emptyUsage = (): Usage => ({
  promptTokens: 0,
  completionTokens: 0,
  cacheHitTokens: 0,
  cacheMissTokens: 0,
});

/** Приводит ответ SSE к полному Usage: провайдер может не прислать cache-поля. */
export function normalizeUsage(raw: Partial<Usage> | null | undefined): Usage {
  const promptTokens = Number(raw?.promptTokens) || 0;
  const completionTokens = Number(raw?.completionTokens) || 0;
  const cacheHitTokens = Number(raw?.cacheHitTokens) || 0;
  const reportedMiss = Number(raw?.cacheMissTokens) || 0;
  const cacheMissTokens = reportedMiss > 0 ? reportedMiss : Math.max(promptTokens - cacheHitTokens, 0);

  return { promptTokens, completionTokens, cacheHitTokens, cacheMissTokens };
}

export function addUsage(total: Usage, next: Usage): Usage {
  return {
    promptTokens: total.promptTokens + next.promptTokens,
    completionTokens: total.completionTokens + next.completionTokens,
    cacheHitTokens: total.cacheHitTokens + next.cacheHitTokens,
    cacheMissTokens: total.cacheMissTokens + next.cacheMissTokens,
  };
}

/** Доля входа, пришедшая из кэша: 0..1. */
export function cacheHitRate(usage: Usage): number {
  const prompt = usage.cacheHitTokens + usage.cacheMissTokens;
  if (prompt <= 0) return 0;
  return usage.cacheHitTokens / prompt;
}

export function estimateCostUsd(usage: Usage): number {
  return (
    (usage.cacheHitTokens * DEEPSEEK_PRICING.cacheHit +
      usage.cacheMissTokens * DEEPSEEK_PRICING.cacheMiss +
      usage.completionTokens * DEEPSEEK_PRICING.output) /
    1_000_000
  );
}

export function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

export function formatPercent(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

/** Стоимость в долях цента — печатаем больше знаков, иначе всё округлится в $0.00. */
export function formatUsd(value: number): string {
  if (value === 0) return "$0";
  if (value < 0.01) return `$${value.toFixed(5)}`;
  return `$${value.toFixed(4)}`;
}
