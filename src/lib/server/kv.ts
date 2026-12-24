/**
 * KV-хранилище для serverless: Upstash Redis по REST, а без ключей — память процесса.
 *
 * Файл SQLite в serverless не переживает перезапуск функции, поэтому история чата
 * и факты памяти агента живут в Redis. Локально (нет переменных окружения) тот же
 * интерфейс реализует Map: поведение кода одинаковое, разница только в живучести.
 *
 * Подходят оба набора переменных, которые подставляет Vercel:
 *   UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN
 *   KV_REST_API_URL / KV_REST_API_TOKEN
 */

export type KvBackend = 'upstash' | 'memory';

export interface KvStore {
  readonly backend: KvBackend;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec?: number): Promise<void>;
  /**
   * Атомарно меняет целочисленный счётчик и возвращает новое значение.
   * В Redis это `INCRBY`, поэтому параллельные запросы не теряют списания.
   * Для нового ключа выставляется TTL; существующий ключ TTL продлевает.
   */
  incr(key: string, delta: number, ttlSec: number): Promise<number>;
  del(key: string): Promise<void>;
  /** LPUSH + LTRIM + EXPIRE одним round-trip: список всегда ограничен сверху. */
  push(key: string, values: string[], options: { max: number; ttlSec: number }): Promise<void>;
  /** LRANGE в хронологическом порядке (старые первыми). */
  range(key: string, limit?: number): Promise<string[]>;
}

/** Страховка для memory-бэкенда: инстанс не должен расти бесконечно. */
const MAX_MEMORY_KEYS = 500;

interface RedisReply {
  result?: unknown;
  error?: string;
}

export interface UpstashOptions {
  url: string;
  token: string;
  /** Подменяется в тестах: реальный fetch в юнит-тестах не нужен. */
  fetchImpl?: typeof fetch;
}

export function createUpstashKv({
  url,
  token,
  fetchImpl = fetch,
}: UpstashOptions): KvStore {
  const origin = url.replace(/\/+$/, '');

  async function request(path: string, body: unknown): Promise<unknown[]> {
    const response = await fetchImpl(`${origin}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
    });

    if (!response.ok) {
      throw new Error(`Upstash ответил HTTP ${response.status}`);
    }

    const payload = (await response.json()) as RedisReply | RedisReply[];
    const items = Array.isArray(payload) ? payload : [payload];

    return items.map((item) => {
      if (item && typeof item.error === 'string') throw new Error(`Upstash: ${item.error}`);
      return item?.result;
    });
  }

  return {
    backend: 'upstash',

    async get(key) {
      const [value] = await request('/', ['GET', key]);
      return typeof value === 'string' ? value : null;
    },

    async set(key, value, ttlSec) {
      const command = ttlSec ? ['SET', key, value, 'EX', String(ttlSec)] : ['SET', key, value];
      await request('/', command);
    },

    async incr(key, delta, ttlSec) {
      const [value] = await request('/pipeline', [
        ['INCRBY', key, String(Math.trunc(delta))],
        ['EXPIRE', key, String(ttlSec)],
      ]);
      const next = Number(value);
      if (!Number.isFinite(next)) {
        throw new Error('Upstash: INCRBY вернул не число');
      }
      return next;
    },

    async del(key) {
      await request('/', ['DEL', key]);
    },

    async push(key, values, { max, ttlSec }) {
      if (values.length === 0) return;

      await request('/pipeline', [
        ['LPUSH', key, ...values],
        ['LTRIM', key, '0', String(max - 1)],
        ['EXPIRE', key, String(ttlSec)],
      ]);
    },

    async range(key, limit) {
      const stop = typeof limit === 'number' && limit > 0 ? String(limit - 1) : '-1';
      const [values] = await request('/', ['LRANGE', key, '0', stop]);
      if (!Array.isArray(values)) return [];
      // LRANGE отдаёт новые первыми — разворачиваем в хронологию.
      return values.filter((item): item is string => typeof item === 'string').reverse();
    },
  };
}


interface MemoryEntry {
  kind: 'string' | 'list';
  value: string | string[];
  expiresAt: number | null;
}

/** Тот же контракт без сети: dev-сервер, тесты, сборка без ключей. */
export function createMemoryKv(now: () => number = Date.now): KvStore {
  const store = new Map<string, MemoryEntry>();

  function alive(key: string): MemoryEntry | null {
    const entry = store.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= now()) {
      store.delete(key);
      return null;
    }
    return entry;
  }

  function prune() {
    if (store.size <= MAX_MEMORY_KEYS) return;

    for (const key of store.keys()) {
      if (store.size <= MAX_MEMORY_KEYS) return;
      if (!alive(key)) store.delete(key);
    }

    // Всё ещё много живых ключей — режем самые старые (Map хранит порядок вставки).
    for (const key of store.keys()) {
      if (store.size <= MAX_MEMORY_KEYS) return;
      store.delete(key);
    }
  }

  function put(key: string, entry: MemoryEntry) {
    store.set(key, entry);
    prune();
  }

  return {
    backend: 'memory',

    async get(key) {
      const entry = alive(key);
      return entry && entry.kind === 'string' ? (entry.value as string) : null;
    },

    async set(key, value, ttlSec) {
      put(key, {
        kind: 'string',
        value,
        expiresAt: ttlSec ? now() + ttlSec * 1000 : null,
      });
    },

    async incr(key, delta, ttlSec) {
      const entry = alive(key);
      const raw = entry && entry.kind === 'string' ? Number(entry.value) : 0;
      const base = Number.isFinite(raw) ? raw : 0;
      const next = base + Math.trunc(delta);

      put(key, {
        kind: 'string',
        value: String(next),
        expiresAt: ttlSec ? now() + ttlSec * 1000 : null,
      });

      return next;
    },

    async del(key) {
      store.delete(key);
    },

    async push(key, values, { max, ttlSec }) {
      if (values.length === 0) return;

      const entry = alive(key);
      const list = entry && entry.kind === 'list' ? (entry.value as string[]) : [];
      // Новые значения в конец: range отдаёт «старыми первыми», как LRANGE + reverse.
      const next = [...list, ...values].slice(-max);

      put(key, {
        kind: 'list',
        value: next,
        expiresAt: ttlSec ? now() + ttlSec * 1000 : null,
      });
    },

    async range(key, limit) {
      const entry = alive(key);
      if (!entry || entry.kind !== 'list') return [];

      const list = entry.value as string[];
      if (!limit || limit <= 0) return [...list];
      return list.slice(-limit);
    },
  };
}

const globalForKv = globalThis as unknown as { __codesageKv?: KvStore };

/** Один клиент на процесс: dev Next.js перезагружает модули, соединения множить нельзя. */
export function getKv(): KvStore {
  if (globalForKv.__codesageKv) return globalForKv.__codesageKv;

  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;

  const store = url && token ? createUpstashKv({ url, token }) : createMemoryKv();

  if (!url || !token) {
    console.warn(
      '[CodeSage] Redis не настроен: история чата и память агента живут только в памяти инстанса. ' +
        'Для Vercel задайте UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN (или KV_REST_API_URL/KV_REST_API_TOKEN).',
    );
  }

  globalForKv.__codesageKv = store;
  return store;
}

/** Только для тестов: сбросить синглтон между кейсами. */
export function resetKvCache(): void {
  delete globalForKv.__codesageKv;
}
