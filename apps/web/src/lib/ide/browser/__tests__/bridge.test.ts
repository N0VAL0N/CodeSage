import { describe, it, expect } from 'vitest';
import { createDomBridge, type FrameTarget, type ParentTarget } from '../bridge';
import { BRIDGE_REQUEST, BRIDGE_RESPONSE, type BridgeRequest } from '../protocol';

interface FakeParent extends ParentTarget {
  emit: (event: { source: unknown; data: unknown }) => void;
  size: () => number;
}

function fakeParent(): FakeParent {
  const handlers = new Set<(event: MessageEvent) => void>();

  return {
    addEventListener: (_type, handler) => {
      handlers.add(handler);
    },
    removeEventListener: (_type, handler) => {
      handlers.delete(handler);
    },
    emit: (event) => {
      for (const handler of handlers) handler(event as unknown as MessageEvent);
    },
    size: () => handlers.size,
  };
}

/** Фрейм, который сразу отвечает так, как это сделал бы `PREVIEW_BRIDGE_SCRIPT`. */
function answeringFrame(parent: FakeParent, sent: BridgeRequest[], reply: (request: BridgeRequest) => unknown) {
  const frame: FrameTarget = {
    postMessage(message) {
      const request = message as BridgeRequest;
      sent.push(request);
      parent.emit({ source: frame, data: reply(request) });
    },
  };

  return frame;
}

describe('createDomBridge', () => {
  it('без окна фрейма моста нет', () => {
    expect(createDomBridge(null, { parent: fakeParent() })).toBeNull();
  });

  it('шлёт запрос по нашему каналу и возвращает результат по id', async () => {
    const parent = fakeParent();
    const sent: BridgeRequest[] = [];
    const frame = answeringFrame(parent, sent, (request) => ({
      __codesage: BRIDGE_RESPONSE,
      id: request.id,
      ok: true,
      result: { nodes: [], total: 0, truncated: false },
    }));

    const bridge = createDomBridge(frame, { parent });
    const reply = await bridge!.send('snapshot');

    expect(reply.ok).toBe(true);
    expect(sent[0].__codesage).toBe(BRIDGE_REQUEST);
    expect(sent[0].action).toBe('snapshot');

    bridge!.dispose();
  });

  it('игнорирует ответы чужого источника и посторонние сообщения', async () => {
    const parent = fakeParent();
    const sent: BridgeRequest[] = [];
    const frame = answeringFrame(parent, sent, () => undefined);
    const bridge = createDomBridge(frame, { parent, timeoutMs: 20 });

    const pending = bridge!.send('click', { ref: 4 });

    // Чужое окно пытается выдать себя за наш фрейм — ответ не принимаем.
    parent.emit({
      source: { postMessage: () => undefined },
      data: { __codesage: BRIDGE_RESPONSE, id: sent[0].id, ok: true, result: 'подделка' },
    });
    parent.emit({ source: frame, data: { hello: 'мимо' } });

    const reply = await pending;
    expect(reply.ok).toBe(false);
    expect(reply.error).toContain('не ответил');

    bridge!.dispose();
  });

  it('сообщает об ошибке, если фрейм молчит до таймаута', async () => {
    const parent = fakeParent();
    const sent: BridgeRequest[] = [];
    const frame = answeringFrame(parent, sent, () => undefined);
    const bridge = createDomBridge(frame, { parent, timeoutMs: 5 });

    const reply = await bridge!.send('read', { ref: 1 });

    expect(reply).toEqual({ ok: false, error: expect.stringContaining('не ответил') });
    bridge!.dispose();
  });

  it('dispose снимает подписку и больше не держит таймеры', async () => {
    const parent = fakeParent();
    const sent: BridgeRequest[] = [];
    const frame = answeringFrame(parent, sent, () => undefined);
    const bridge = createDomBridge(frame, { parent, timeoutMs: 5 });

    const pending = bridge!.send('click', { ref: 1 });
    expect(parent.size()).toBe(1);

    bridge!.dispose();
    expect(parent.size()).toBe(0);
    // Незавершённый шаг закрывается ошибкой, а не висит вечно.
    await expect(pending).resolves.toEqual({
      ok: false,
      error: expect.stringContaining('закрыт'),
    });
  });

  it('ловит исключение postMessage как ошибку шага', async () => {
    const parent = fakeParent();
    const frame: FrameTarget = {
      postMessage() {
        throw new Error('окно уже закрыто');
      },
    };
    const bridge = createDomBridge(frame, { parent });

    const reply = await bridge!.send('snapshot');

    expect(reply).toEqual({ ok: false, error: 'окно уже закрыто' });
    bridge!.dispose();
  });
});
