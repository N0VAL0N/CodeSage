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

/** 2026-12-11T20:00:00Z: до сброса 4 часа. */
const NOW = Date.UTC(2026, 11, 11, 20, 0, 0);
const LIMITS = { free: 1_000, pro: 5_000, generator: 5_000 };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('дневной бюджет в KV', () => {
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

  it('новые сутки считаются с нуля: ключ включает дату', async () => {
    const store = createMemoryKv();

    await chargeBudget('3.3.3.3', 900, { store, now: NOW, limits: LIMITS });
    const nextDay = await readBudget('3.3.3.3', {
      store,
      now: NOW + 5 * 60 * 60 * 1000,
      limits: LIMITS,
    });

    expect(nextDay.used).toBe(0);
    expect(nextDay.remaining).toBe(1_000);
  });

  it('клиенты и планы не мешают друг другу', async () => {
    const store = createMemoryKv();

    await chargeBudget('4.4.4.4', 1_000, { store, now: NOW, limits: LIMITS });

    const other = await readBudget('5.5.5.5', { store, now: NOW, limits: LIMITS });
    const pro = await readBudget('4.4.4.4', { store, now: NOW, limits: LIMITS, plan: 'pro' });

    expect(other.remaining).toBe(1_000);
    expect(pro).toMatchObject({ plan: 'pro', limit: 5_000, used: 0 });
  });

  it('ключ и TTL описывают сутки и план', () => {
    expect(budgetKey('6.6.6.6', 'free', NOW)).toBe('codesage:budget:free:2026-12-11:6.6.6.6');
    // До сброса 4 часа плюс запас 12 часов — счётчик не истечёт раньше времени.
    expect(budgetTtlSec(NOW)).toBe(16 * 60 * 60);
  });

  it('лимиты берутся из env, мусор в переменной — значения по умолчанию', () => {
    vi.stubEnv('FREE_DAILY_TOKENS', '42');
    expect(planLimits().free).toBe(42);

    vi.stubEnv('PRO_DAILY_TOKENS', 'не число');
    expect(planLimits().pro).toBeGreaterThan(0);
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

    expect(message).toContain('лимит токенов исчерпан');
    expect(message).toContain('4 ч');
    expect(message).toContain('кэш');
  });
});
