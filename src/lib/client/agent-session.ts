import type { AgentMessage } from '@/lib/core/agent/history';
import { DEFAULT_CONTOUR, isContourId, type ContourId } from '@/lib/core/profiles';

/**
 * Клиентское состояние агента: выбранный контур и чтение облачной памяти.
 *
 * Сам диалог живёт в KV на сервере (src/lib/server/chat-store.ts): так история
 * переживает перезагрузку вкладки и переезд запроса на другой serverless-инстанс.
 */

const CONTOUR_KEY = 'codesage:agent-contour';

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

/**
 * Контур как внешний стор: `useSyncExternalStore` даёт одинаковый первый рендер
 * на сервере и клиенте (DEFAULT_CONTOUR), а сохранённый выбор подхватывает после
 * монтирования — без setState в эффекте и без расхождения гидратации.
 */
const contourListeners = new Set<() => void>();

/** undefined — значение ещё не читали из localStorage. */
let cachedContour: ContourId | undefined;

export function saveContour(contour: ContourId): void {
  cachedContour = contour;

  try {
    window.localStorage.setItem(CONTOUR_KEY, contour);
  } catch {
    // Приватный режим: контур проживёт до перезагрузки.
  }

  for (const listener of contourListeners) listener();
}

export function getContourSnapshot(): ContourId {
  if (typeof window === 'undefined') return DEFAULT_CONTOUR;
  cachedContour ??= loadContour() ?? DEFAULT_CONTOUR;
  return cachedContour;
}

export function getServerContourSnapshot(): ContourId {
  return DEFAULT_CONTOUR;
}

export function subscribeContour(listener: () => void): () => void {
  contourListeners.add(listener);

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== CONTOUR_KEY) return;
    cachedContour = undefined;
    listener();
  };

  window.addEventListener('storage', onStorage);

  return () => {
    contourListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export interface RemoteHistory {
  messages: AgentMessage[];
  facts: string[];
  /** Итерационная память аккаунта: что агент уже делал в прошлых сессиях. */
  accountMemory: string[];
}

const EMPTY_REMOTE_HISTORY: RemoteHistory = { messages: [], facts: [], accountMemory: [] };

/** Пустой результат вместо исключения: без памяти агент всё равно работает. */
export async function loadRemoteHistory(sessionId: string): Promise<RemoteHistory> {
  try {
    const response = await fetch(
      `/api/agent/history?sessionId=${encodeURIComponent(sessionId)}`,
      { headers: { Accept: 'application/json' } },
    );
    if (!response.ok) return EMPTY_REMOTE_HISTORY;

    const body = (await response.json()) as Partial<RemoteHistory>;
    return {
      messages: Array.isArray(body.messages) ? body.messages : [],
      facts: Array.isArray(body.facts) ? body.facts : [],
      accountMemory: Array.isArray(body.accountMemory) ? body.accountMemory : [],
    };
  } catch {
    return EMPTY_REMOTE_HISTORY;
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
