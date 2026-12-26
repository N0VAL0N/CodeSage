import { describe, it, expect } from 'vitest';
import {
  DEFAULT_BUDGET_LIMITS,
  billableTokens,
  budgetResetSeconds,
  budgetShare,
  budgetState,
  compactTokens,
  dayStamp,
  formatBudget,
  formatBudgetReset,
  formatResetClock,
  isBudgetExhausted,
  isBudgetWarning,
  isoWeekStamp,
  nextResetAt,
  nextWeekResetAt,
} from '../budget';

/** 2026-12-11T20:00:00Z — не граница суток, чтобы было где ошибиться. */
const NOW = Date.UTC(2026, 11, 11, 20, 0, 0);

describe('billableTokens', () => {
  it('считает промахи кэша и ответ модели, попадания в кэш не в счёт', () => {
    expect(
      billableTokens({
        promptTokens: 10_000,
        completionTokens: 500,
        cacheHitTokens: 9_000,
        cacheMissTokens: 1_000,
      }),
    ).toBe(1_500);
  });

  it('без полей кэша считает весь вход промахом', () => {
    expect(billableTokens({ promptTokens: 2_000, completionTokens: 300 })).toBe(2_300);
  });

  it('не уходит в минус при странных данных провайдера', () => {
    expect(
      billableTokens({
        promptTokens: 100,
        completionTokens: -50,
        cacheHitTokens: 500,
        cacheMissTokens: 0,
      }),
    ).toBe(0);
  });
});

describe('неделя квоты', () => {
  it('ключ суток остаётся для счётчика задач', () => {
    expect(dayStamp(NOW)).toBe('2026-12-11');
    expect(dayStamp(Date.UTC(2026, 0, 1, 0, 0, 1))).toBe('2026-01-01');
  });

  it('ISO-неделя учитывает границы года', () => {
    expect(isoWeekStamp(NOW)).toBe('2026-W50');
    expect(isoWeekStamp(Date.UTC(2026, 0, 1, 12))).toBe('2026-W01');
    expect(isoWeekStamp(Date.UTC(2025, 11, 29, 12))).toBe('2026-W01');
    expect(isoWeekStamp(Date.UTC(2026, 11, 31, 12))).toBe('2026-W53');
    expect(isoWeekStamp(Date.UTC(2027, 0, 1, 12))).toBe('2026-W53');
  });

  it('дневной сброс остаётся для задач, недельный — понедельник 00:00 UTC', () => {
    expect(nextResetAt(NOW)).toBe(Date.UTC(2026, 11, 12));
    expect(nextResetAt(Date.UTC(2026, 11, 11, 23, 59, 59))).toBe(Date.UTC(2026, 11, 12));
    expect(nextResetAt(Date.UTC(2026, 11, 12, 0, 0, 0))).toBe(Date.UTC(2026, 11, 13));

    // NOW — пятница 11 декабря 2026, 20:00 UTC: следующий понедельник 14 декабря.
    expect(nextWeekResetAt(NOW)).toBe(Date.UTC(2026, 11, 14));
    expect(nextWeekResetAt(Date.UTC(2026, 11, 14, 0, 0, 0))).toBe(Date.UTC(2026, 11, 21));
    expect(nextWeekResetAt(Date.UTC(2026, 11, 13, 23, 59, 59))).toBe(Date.UTC(2026, 11, 14));
  });

  it('переход через 31 декабря не ломает месяц и год', () => {
    expect(dayStamp(Date.UTC(2026, 11, 31, 12))).toBe('2026-12-31');
    expect(nextResetAt(Date.UTC(2026, 11, 31, 12))).toBe(Date.UTC(2027, 0, 1));
    // 31 декабря 2026 — четверг, следующий понедельник уже в 2027 году.
    expect(nextWeekResetAt(Date.UTC(2026, 11, 31, 12))).toBe(Date.UTC(2027, 0, 4));
  });
});

describe('budgetState', () => {
  it('считает остаток и не отдаёт отрицательное значение', () => {
    const fresh = budgetState('free', DEFAULT_BUDGET_LIMITS.free, 0, NOW);
    expect(fresh).toMatchObject({ plan: 'free', limit: 300_000, used: 0, remaining: 300_000 });
    expect(fresh.resetAt).toBe(nextWeekResetAt(NOW));

    const overspent = budgetState('free', 1_000, 5_000, NOW);
    expect(overspent.remaining).toBe(0);
    expect(overspent.used).toBe(5_000);
    expect(isBudgetExhausted(overspent)).toBe(true);
  });

  it('мягкий порог срабатывает на 80%, но не на исчерпанной квоте', () => {
    expect(isBudgetWarning(budgetState('free', 1_000, 799, NOW))).toBe(false);
    expect(isBudgetWarning(budgetState('free', 1_000, 800, NOW))).toBe(true);
    expect(isBudgetWarning(budgetState('free', 1_000, 1_000, NOW))).toBe(false);
    expect(DEFAULT_BUDGET_LIMITS).toMatchObject({
      free: 300_000,
      standard: 2_000_000,
      pro: 8_000_000,
      team: 30_000_000,
    });
  });

  it('нулевой лимит и мусор в числах не дают «вечный безлимит»', () => {
    const broken = budgetState('free', Number.NaN, Number.NaN, NOW);
    expect(broken.limit).toBe(1);
    expect(broken.used).toBe(0);
    expect(isBudgetExhausted(broken)).toBe(false);
  });

  it('доля расхода зажата в 0..1', () => {
    expect(budgetShare(budgetState('free', 1_000, 0, NOW))).toBe(0);
    expect(budgetShare(budgetState('free', 1_000, 250, NOW))).toBe(0.25);
    expect(budgetShare(budgetState('free', 1_000, 4_000, NOW))).toBe(1);
  });

  it('Retry-After — до сброса, минимум одна секунда', () => {
    const state = budgetState('free', 1_000, 1_000, NOW);
    expect(budgetResetSeconds(state, NOW)).toBe(52 * 60 * 60);
    expect(budgetResetSeconds(state, state.resetAt)).toBe(1);
  });
});

describe('форматирование для интерфейса', () => {
  it('сжимает токены', () => {
    expect(compactTokens(950)).toBe('950');
    expect(compactTokens(87_200)).toBe('87.2k');
    expect(compactTokens(100_000)).toBe('100k');
    expect(compactTokens(2_000_000)).toBe('2M');
    expect(compactTokens(1_000_000_000)).toBe('1B');
    expect(DEFAULT_BUDGET_LIMITS.unlimited ?? 0).toBeGreaterThan(DEFAULT_BUDGET_LIMITS.team);
  });

  it('печатает остаток и время сброса', () => {
    const state = budgetState('free', 100_000, 12_800, NOW);
    expect(formatBudget(state)).toBe('87.2k из 100k');
    expect(formatBudgetReset(state, NOW)).toBe('2 д 4 ч');
    expect(formatBudgetReset(state, state.resetAt - 4 * 60 * 60_000)).toBe('4 ч 0 мин');
    expect(formatBudgetReset(state, state.resetAt - 12 * 60_000)).toBe('12 мин');
    expect(formatBudgetReset(state, state.resetAt)).toBe('меньше минуты');
  });

  it('время сброса печатается по местным часам с днём недели', () => {
    // Локальная дата, чтобы тест не зависел от часового пояса машины:
    // 14 декабря 2026 — понедельник.
    const local = new Date(2026, 11, 14, 5, 7, 0).getTime();
    expect(formatResetClock(local)).toBe('пн, 14.12 05:07');
  });
});
