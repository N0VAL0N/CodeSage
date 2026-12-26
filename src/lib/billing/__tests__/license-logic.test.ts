import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Логика активации не должна зависеть от живой Neon в тестах: подменяем `getDb`
 * цепочкой-заглушкой. Порядок `update` фиксирован реализацией: сначала ключ,
 * потом счётчик мест лицензии.
 */
const holder = vi.hoisted(() => ({
  state: {
    keyRecord: null as unknown,
    claimed: [] as unknown[],
    updatedRows: [] as unknown[],
    updates: 0,
  },
}));

vi.mock('@/db', () => ({
  getDb: () => ({
    query: {
      activationKeys: {
        findFirst: async () => holder.state.keyRecord,
      },
    },
    update: () => {
      const index = holder.state.updates;
      holder.state.updates += 1;
      const builder = {
        set: () => builder,
        where: () => builder,
        returning: async () => (index === 0 ? holder.state.claimed : holder.state.updatedRows),
      };
      return builder;
    },
  }),
}));

const { LicenseError, activateLicenseKey, activateTesterToken } = await import('../license-logic');

const validUntil = new Date(Date.now() + 86_400_000);

function license(overrides: Record<string, unknown> = {}) {
  return { id: 'lic-1', plan: 'student_pro', totalSeats: 10, usedSeats: 3, validUntil, ...overrides };
}

function keyRecord(overrides: Record<string, unknown> = {}) {
  return { id: 'key-1', keyCode: 'CODESAGE-AB12-CD34', isUsed: false, license: license(), ...overrides };
}

beforeEach(() => {
  holder.state.keyRecord = null;
  holder.state.claimed = [{ id: 'key-1' }];
  holder.state.updatedRows = [{ usedSeats: 4, totalSeats: 10, plan: 'student_pro', validUntil }];
  holder.state.updates = 0;
});

describe('активация ключа', () => {
  it('не находит ключ', async () => {
    holder.state.keyRecord = null;
    await expect(activateLicenseKey('user-1', 'CODESAGE-0000-0000')).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('не даёт активировать уже использованный ключ', async () => {
    holder.state.keyRecord = keyRecord({ isUsed: true });
    const error = await activateLicenseKey('user-1', 'CODESAGE-AB12-CD34').catch((cause) => cause);
    expect(error).toBeInstanceOf(LicenseError);
    expect(error.code).toBe('already_used');
  });

  it('отказывает, если лицензия истекла', async () => {
    holder.state.keyRecord = keyRecord({
      license: license({ validUntil: new Date(Date.now() - 1000) }),
    });
    await expect(activateLicenseKey('user-1', 'CODESAGE-AB12-CD34')).rejects.toMatchObject({
      code: 'expired',
    });
  });

  it('отказывает, если места в лицензии закончились', async () => {
    holder.state.keyRecord = keyRecord({ license: license({ usedSeats: 10 }) });
    await expect(activateLicenseKey('user-1', 'CODESAGE-AB12-CD34')).rejects.toMatchObject({
      code: 'no_seats',
    });
  });

  it('сообщает об already_used, если ключ забрал параллельный запрос', async () => {
    holder.state.keyRecord = keyRecord();
    holder.state.claimed = [];
    await expect(activateLicenseKey('user-1', 'CODESAGE-AB12-CD34')).rejects.toMatchObject({
      code: 'already_used',
    });
  });

  it('активирует ключ, считает остаток мест и поднимает тариф квоты', async () => {
    holder.state.keyRecord = keyRecord();

    const result = await activateLicenseKey('user-1', '  codesage-ab12-cd34  ');

    expect(result).toEqual({
      plan: 'student_pro',
      validUntil,
      seatsLeft: 6,
      quotaPlan: 'standard',
    });
    // Три записи: ключ, счётчик мест лицензии, тариф аккаунта.
    expect(holder.state.updates).toBe(3);
  });
});

describe('активация токена тестировщика', () => {
  it('включает тариф tester одним обновлением аккаунта', async () => {
    holder.state.claimed = [{ id: 'user-1' }];

    const result = await activateTesterToken('user-1');

    expect(result).toEqual({ plan: 'tester', quotaPlan: 'tester' });
    expect(holder.state.updates).toBe(1);
  });

  it('сообщает not_found, если аккаунт не найден', async () => {
    holder.state.claimed = [];
    await expect(activateTesterToken('ghost')).rejects.toMatchObject({ code: 'not_found' });
  });
});
