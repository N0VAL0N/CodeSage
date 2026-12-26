import { afterEach, describe, expect, it, vi } from 'vitest';

import { createMemoryKv, type KvStore } from '../kv';
import {
  consumeTaskQuota,
  freeDailyTasksLimit,
  readTaskQuota,
  refundTaskQuota,
  safeConsumeTaskQuota,
  safeRefundTaskQuota,
  taskQuotaExhaustedMessage,
  taskQuotaKey,
} from '../task-quota';

const NOW = Date.UTC(2026, 11, 11, 20, 0, 0);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('дневной лимит генераций задач', () => {
  it('новый Free видит полный лимит', async () => {
    const store = createMemoryKv();

    const state = await readTaskQuota('user-1', { store, now: NOW, freeLimit: 3 });

    expect(state).toMatchObject({
      plan: 'free',
      limit: 3,
      used: 0,
      remaining: 3,
      unlimited: false,
    });
  });

  it('третья генерация проходит, четвёртая блокируется', async () => {
    const store = createMemoryKv();

    const first = await consumeTaskQuota('user-2', { store, now: NOW, freeLimit: 3 });
    const second = await consumeTaskQuota('user-2', { store, now: NOW, freeLimit: 3 });
    const third = await consumeTaskQuota('user-2', { store, now: NOW, freeLimit: 3 });
    const fourth = await consumeTaskQuota('user-2', { store, now: NOW, freeLimit: 3 });

    expect([first.allowed, second.allowed, third.allowed]).toEqual([true, true, true]);
    expect(fourth.allowed).toBe(false);
    expect(fourth.state.used).toBe(3);
    expect(fourth.state.remaining).toBe(0);
  });

  it('Pro и Team не тратят счётчик и остаются безлимитными', async () => {
    const store = createMemoryKv();

    const first = await consumeTaskQuota('user-3', { store, now: NOW, plan: 'pro' });
    const second = await consumeTaskQuota('user-3', { store, now: NOW, plan: 'team' });

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(first.state).toMatchObject({
      plan: 'pro',
      limit: null,
      remaining: null,
      unlimited: true,
    });
    expect(second.state).toMatchObject({
      plan: 'team',
      limit: null,
      remaining: null,
      unlimited: true,
    });
    await expect(store.get(taskQuotaKey('user-3', 'pro', NOW))).resolves.toBeNull();
  });

  it('новые сутки начинаются с нуля, пользователи не мешают друг другу', async () => {
    const store = createMemoryKv();

    await consumeTaskQuota('user-4', { store, now: NOW, freeLimit: 1 });
    const other = await readTaskQuota('user-5', { store, now: NOW, freeLimit: 1 });
    const nextDay = await readTaskQuota('user-4', {
      store,
      now: NOW + 5 * 60 * 60 * 1000,
      freeLimit: 1,
    });

    expect(other.remaining).toBe(1);
    expect(nextDay.remaining).toBe(1);
  });

  it('лимит берётся из env, мусор — значение по умолчанию', () => {
    vi.stubEnv('FREE_DAILY_TASKS', '2');
    expect(freeDailyTasksLimit()).toBe(2);

    vi.stubEnv('FREE_DAILY_TASKS', 'не число');
    expect(freeDailyTasksLimit()).toBe(3);
  });

  it('неудачная генерация возвращает резерв и не блокирует следующую попытку', async () => {
    const store = createMemoryKv();

    const first = await consumeTaskQuota('user-refund', { store, now: NOW, freeLimit: 3 });
    const second = await consumeTaskQuota('user-refund', { store, now: NOW, freeLimit: 3 });
    const refunded = await refundTaskQuota('user-refund', { store, now: NOW, freeLimit: 3 });
    const third = await consumeTaskQuota('user-refund', { store, now: NOW, freeLimit: 3 });

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(refunded).toMatchObject({ used: 1, remaining: 2 });
    expect(third.allowed).toBe(true);
    expect(third.state).toMatchObject({ used: 2, remaining: 1 });
  });

  it('возврат на нулевом счётчике не уходит в минус', async () => {
    const store = createMemoryKv();

    const state = await refundTaskQuota('user-empty', { store, now: NOW, freeLimit: 3 });

    expect(state).toMatchObject({ used: 0, remaining: 3 });
    await expect(store.get(taskQuotaKey('user-empty', 'free', NOW))).resolves.toBeNull();
  });

  it('падение KV не роняет генерацию: safe-вариант возвращает null', async () => {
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

    await expect(safeConsumeTaskQuota('user-6', { store: broken, now: NOW })).resolves.toBeNull();
    await expect(safeRefundTaskQuota('user-6', { store: broken, now: NOW })).resolves.toBeNull();
    warn.mockRestore();
  });

  it('текст отказа называет лимит и время сброса', () => {
    const message = taskQuotaExhaustedMessage(
      {
        plan: 'free',
        limit: 3,
        used: 3,
        remaining: 0,
        resetAt: NOW + 4 * 60 * 60 * 1000,
        unlimited: false,
      },
      NOW,
    );

    expect(message).toContain('3 задачи');
    expect(message).toContain('4 ч');
  });
});
