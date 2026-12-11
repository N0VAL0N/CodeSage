import type { AgentMessage } from '@/lib/core/agent/history';
import { isContourId, type ContourId } from '@/lib/core/profiles';

/**
 * Сессия агента на клиенте: идентификатор в localStorage + чтение облачной памяти.
 *
 * Сам диалог живёт в KV на сервере (src/lib/server/chat-store.ts): так история
 * переживает перезагрузку вкладки и переезд запроса на другой serverless-инстанс.
 */

const STORAGE_KEY = 'codesage:agent-session';
const CONTOUR_KEY = 'codesage:agent-contour';

/** Тот же алфавит, что проверяет сервер: 32 символа без дефисов. */
function createSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }

  // Safari без randomUUID — запасной вариант из Math.random.
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
}

/** null на сервере: страница вызывается только из браузера. */
export function getAgentSessionId(): string | null {
  if (typeof window === 'undefined') return null;

  try {
    const existing = window.localStorage.getItem(STORAGE_KEY);
    if (existing && /^[A-Za-z0-9_-]{6,64}$/.test(existing)) return existing;

    const created = createSessionId();
    window.localStorage.setItem(STORAGE_KEY, created);
    return created;
  } catch {
    // Приватный режим: сессия живёт только в памяти вкладки.
    return createSessionId();
  }
}

/** «Новый чат»: новый id означает и новую историю в KV, старое уходит по TTL. */
export function resetAgentSession(): string {
  const created = createSessionId();

  try {
    window.localStorage.setItem(STORAGE_KEY, created);
  } catch {
    // ignore
  }

  return created;
}

/**
 * Контур помним между перезагрузками: смена контура — явное действие
 * пользователя, иначе режим «терялся» бы на каждом монтировании страницы.
 */
export function loadContour(): ContourId | null {
  if (typeof window === 'undefined') return null;

  try {
    const stored = window.localStorage.getItem(CONTOUR_KEY);
    return isContourId(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function saveContour(contour: ContourId): void {
  try {
    window.localStorage.setItem(CONTOUR_KEY, contour);
  } catch {
    // Приватный режим: контур проживёт до перезагрузки.
  }
}

export interface RemoteHistory {
  messages: AgentMessage[];
  facts: string[];
}

/** Пустой результат вместо исключения: без памяти агент всё равно работает. */
export async function loadRemoteHistory(sessionId: string): Promise<RemoteHistory> {
  try {
    const response = await fetch(
      `/api/agent/history?sessionId=${encodeURIComponent(sessionId)}`,
      { headers: { Accept: 'application/json' } },
    );
    if (!response.ok) return { messages: [], facts: [] };

    const body = (await response.json()) as Partial<RemoteHistory>;
    return {
      messages: Array.isArray(body.messages) ? body.messages : [],
      facts: Array.isArray(body.facts) ? body.facts : [],
    };
  } catch {
    return { messages: [], facts: [] };
  }
}

export async function clearRemoteHistory(sessionId: string): Promise<boolean> {
  try {
    const response = await fetch(
      `/api/agent/history?sessionId=${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' },
    );
    return response.ok;
  } catch {
    return false;
  }
}
