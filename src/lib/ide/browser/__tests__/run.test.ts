import { describe, it, expect, vi } from 'vitest';
import { runBrowserPlan, type SendToPreview } from '../run';
import type { BridgeReply } from '../protocol';

const ok = (result: string): BridgeReply => ({ ok: true, result });
const fail = (error: string): BridgeReply => ({ ok: false, error });

describe('runBrowserPlan', () => {
  it('исполняет шаги по порядку и обновляет снимок после изменяющих действий', async () => {
    const calls: string[] = [];
    const refresh = vi.fn(async () => undefined);

    const send: SendToPreview = async (action) => {
      calls.push(action);
      return ok(`${action} ок`);
    };

    const result = await runBrowserPlan(
      [
        { action: 'type', ref: 2, text: 'Иван' },
        { action: 'click', ref: 3 },
        { action: 'assert', ref: 4, text: 'Иван' },
      ],
      send,
      { refresh },
    );

    expect(result.ok).toBe(true);
    expect(calls).toEqual(['type', 'click', 'assert']);
    // type и click меняют страницу, assert — нет.
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(result.outcomes.map((outcome) => outcome.ok)).toEqual([true, true, true]);
  });

  it('останавливается на первом сбое и не трогает остальные шаги', async () => {
    const calls: string[] = [];
    const onStep = vi.fn();

    const send: SendToPreview = async (action) => {
      calls.push(action);
      return action === 'click' ? fail('элемент не найден') : ok('ок');
    };

    const result = await runBrowserPlan(
      [
        { action: 'click', ref: 1 },
        { action: 'assert', ref: 2 },
      ],
      send,
      { onStep },
    );

    expect(result.ok).toBe(false);
    expect(result.stoppedAt).toBe(0);
    expect(calls).toEqual(['click']);
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(result.outcomes[0].detail).toBe('элемент не найден');
  });

  it('сжимает журнал: одна строка на шаг, без переносов', async () => {
    const result = await runBrowserPlan(
      [{ action: 'read', ref: 1 }],
      async () => ok('многострочный\nтекст\nс переносами   и пробелами'),
    );

    expect(result.log).toHaveLength(1);
    expect(result.log[0]).toContain('многострочный текст с переносами и пробелами');
    expect(result.log[0]).not.toContain('\n');
  });

  it('отдаёт сбой шагу, который не ответил вовремя', async () => {
    // Мост молчит: прогон не должен висеть вместе с ним.
    const send: SendToPreview = () => new Promise<BridgeReply>(() => undefined);

    const result = await runBrowserPlan([{ action: 'click', ref: 7 }], send, { stepTimeoutMs: 10 });

    expect(result.ok).toBe(false);
    expect(result.outcomes[0].detail).toContain('не ответил');
  });
});
