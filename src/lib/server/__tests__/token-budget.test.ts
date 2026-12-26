import { describe, it, expect, vi, afterEach } from 'vitest';
import { createMemoryKv, type KvStore } from '../kv';
import {
  budgetExhaustedMessage,
  budgetKey,
  budgetTtlSec,
  chargeBudget,
  planLimits,
  readBudget,
  safeReadBudget,
} from '../token-budget';

/** 2026-12-11T20:00:00Z — пятница, до сброса недели 2 дня 4 часа. */
const NOW = Date.UTC(2026, 11, 11, 20, 0, 0);
const LIMITS = { free: 1_000, standard: 5_000, pro: 8_000, team: 10_000, tester: 20_000 };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('недельный бюджет в KV', () => {
  it('новый клиент видит полный лимит', async () => {
    const store = createMemoryKv();

    const state = await readBudget('1.1.1.1', { store, now: NOW, limits: LIMITS });

    expect(state).toMatchObject({ plan: 'free', limit: 1_000, used: 0, remaining: 1_000 });
  });

  it('списание накапливается и уменьшает остаток', async () => {
    const store = createMemoryKv();

    await chargeBudget('2.2.2.2', 400, { store, now: NOW, limits: LIMITS });
    const state = await chargeBudget('2.2.2.2', 150, { store, now: NOW, limits: LIMITS });

    expect(state.used).toBe(550);
    expect(state.remaining).toBe(450);
  });

  it('новая неделя считается с нуля, а соседний день — нет', async () => {
    const store = createMemoryKv();

    await chargeBudget('3.3.3.3', 900, { store, now: NOW, limits: LIMITS });
    const sameWeek = await readBudget('3.3.3.3', {
      store,
      now: NOW + 5 * 60 * 60 * 1000,
      limits: LIMITS,
    });
    // +3 суток: понедельник 14 декабря 2026, 20:00 UTC — уже новая ISO-неделя.
    const nextWeek = await readBudget('3.3.3.3', {
      store,
      now: NOW + 3 * 24 * 60 * 60 * 1000,
      limits: LIMITS,
    });

    expect(sameWeek.used).toBe(900);
    expect(nextWeek.used).toBe(0);
    expect(nextWeek.remaining).toBe(1_000);
  });

  it('клиенты не мешают друг другу, а апгрейд тарифа сохраняет расход недели', async () => {
    const store = createMemoryKv();

    await chargeBudget('4.4.4.4', 1_000, { store, now: NOW, limits: LIMITS });

    const other = await readBudget('5.5.5.5', { store, now: NOW, limits: LIMITS });
    const standard = await readBudget('4.4.4.4', { store, now: NOW, limits: LIMITS, plan: 'standard' });

    expect(other.remaining).toBe(1_000);
    expect(standard).toMatchObject({ plan: 'standard', limit: 5_000, used: 1_000, remaining: 4_000 });
  });

  it('ключ и TTL описывают неделю без тарифа', () => {
    expect(budgetKey('6.6.6.6', NOW)).toBe('codesage:budget:week:6.6.6.6:2026-W50');
    expect(budgetTtlSec(NOW)).toBe(8 * 24 * 60 * 60);
  });

  it('лимиты берутся из env, мусор в переменной — значения по умолчанию', () => {
    vi.stubEnv('FREE_WEEKLY_TOKENS', '42');
    expect(planLimits().free).toBe(42);

    vi.stubEnv('STANDARD_WEEKLY_TOKENS', 'не число');
    expect(planLimits().standard).toBeGreaterThan(0);

    vi.stubEnv('TESTER_WEEKLY_TOKENS', '777000');
    expect(planLimits().tester).toBe(777000);
  });

  it('тариф тестировщика считает расход по своему лимиту', async () => {
    const store = createMemoryKv();

    const state = await readBudget('8.8.8.8', {
      store,
      now: NOW,
      plan: 'tester',
      limits: LIMITS,
    });

    expect(state).toMatchObject({ plan: 'tester', limit: 20_000, used: 0, remaining: 20_000 });
  });
});

describe('устойчивость квоты', () => {
  it('падение KV не роняет запрос: бюджет возвращается как null', async () => {
    const broken: KvStore = {
      backend: 'memory',
      get: async () => {
        throw new Error('Redis недоступен');
      },
      set: async () => {},
      incr: async () => {
        throw new Error('Redis недоступен');
      },
      del: async () => {},
      push: async () => {},
      range: async () => [],
    };

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(readBudget('7.7.7.7', { store: broken, now: NOW })).rejects.toThrow();
    await expect(safeReadBudget('7.7.7.7', { store: broken, now: NOW })).resolves.toBeNull();
    warn.mockRestore();
  });

  it('текст отказа называет остаток и время сброса', () => {
    const state = {
      plan: 'free' as const,
      limit: 1_000,
      used: 1_000,
      remaining: 0,
      resetAt: NOW + 4 * 60 * 60 * 1000,
    };

    const message = budgetExhaustedMessage(state, NOW);

    expect(message).toContain('Недельный лимит токенов исчерпан');
    expect(message).toContain('Докупите пакет');
    expect(message).toContain('299 ₽');
    expect(message).toContain('4 ч');
    expect(message).toContain('кэш');
  });
});
