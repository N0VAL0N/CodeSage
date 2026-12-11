/**
 * Клиент моста на стороне воркспейса.
 *
 * Мост — это две вещи: проверка, что ответ пришёл именно от нашего iframe, и
 * таймаут, без которого шаг сценария мог бы висеть вечно. Родительское окно и
 * само окно фрейма передаются параметрами, поэтому протокол проверяется в
 * обычном node-тесте, без браузера.
 */

import {
  BRIDGE_REQUEST,
  BRIDGE_RESPONSE,
  SNAPSHOT_TIMEOUT_MS,
  type BridgeAction,
  type BridgeArgs,
  type BridgeReply,
  type BridgeRequest,
} from './protocol';

/** Минимальный контракт окна фрейма: в тестах — заглушка, в браузере — `contentWindow`. */
export interface FrameTarget {
  postMessage(message: unknown, targetOrigin: string): void;
}

/** Контракт родительского окна: нужен только для подписки на `message`. */
export interface ParentTarget {
  addEventListener(type: 'message', handler: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', handler: (event: MessageEvent) => void): void;
}

export interface DomBridge {
  send(action: BridgeAction, args?: BridgeArgs): Promise<BridgeReply>;
  dispose(): void;
}

export interface DomBridgeOptions {
  timeoutMs?: number;
  /** По умолчанию `window`; вынесено наружу, чтобы тест не поднимал DOM. */
  parent?: ParentTarget | null;
}

interface PendingReply {
  resolve: (reply: BridgeReply) => void;
  timer: ReturnType<typeof setTimeout>;
}

const NO_ANSWER = 'предпросмотр не ответил: документ ещё грузится или мост в нём не установлен';

export function createDomBridge(
  frame: FrameTarget | null,
  options: DomBridgeOptions = {},
): DomBridge | null {
  if (!frame) return null;

  const parent =
    options.parent === undefined
      ? typeof window !== 'undefined'
        ? (window as unknown as ParentTarget)
        : null
      : options.parent;
  if (!parent) return null;

  const timeoutMs = options.timeoutMs ?? SNAPSHOT_TIMEOUT_MS;
  const pending = new Map<string, PendingReply>();
  let counter = 0;

  const onMessage = (event: MessageEvent) => {
    const data = event.data as
      | { __codesage?: unknown; id?: unknown; ok?: unknown; result?: unknown; error?: unknown }
      | null;

    if (!data || data.__codesage !== BRIDGE_RESPONSE) return;
    // Отвечать может только наш фрейм: иначе чужое окно подсунуло бы «успех».
    if (event.source !== (frame as unknown)) return;

    const entry = pending.get(typeof data.id === 'string' ? data.id : '');
    if (!entry) return;

    pending.delete(typeof data.id === 'string' ? (data.id as string) : '');
    clearTimeout(entry.timer);
    entry.resolve({
      ok: data.ok === true,
      ...(data.result !== undefined ? { result: data.result } : {}),
      ...(typeof data.error === 'string' ? { error: data.error } : {}),
    });
  };

  parent.addEventListener('message', onMessage);

  return {
    send(action, args) {
      counter += 1;
      const id = `cs-${counter.toString(36)}`;
      const request: BridgeRequest = {
        __codesage: BRIDGE_REQUEST,
        id,
        action,
        ...(args ? { args } : {}),
      };

      return new Promise<BridgeReply>((resolve) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          resolve({ ok: false, error: NO_ANSWER });
        }, timeoutMs);

        pending.set(id, { resolve, timer });

        try {
          frame.postMessage(request, '*');
        } catch (error: unknown) {
          pending.delete(id);
          clearTimeout(timer);
          resolve({ ok: false, error: error instanceof Error ? error.message : String(error) });
        }
      });
    },

    dispose() {
      parent.removeEventListener('message', onMessage);
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        // Незавершённые шаги не должны висеть: закрываем их понятной ошибкой.
        entry.resolve({ ok: false, error: 'мост закрыт: предпросмотр пересобран' });
      }
      pending.clear();
    },
  };
}
