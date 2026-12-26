/**
 * Ограничитель запросов и проверка источника для публичных API-роутов.
 *
 * `checkRateLimit` — быстрый скользящий лимит в памяти инстанса (тесты и
 * аварийный фолбэк). `safeCheckRateLimit` — общий лимит через KV (`INCRBY` в
 * Redis): он переживает холодный старт и считает запросы на всех инстансах.
 * Без Redis оба варианта работают в памяти, как раньше.
 */

import { getKv, type KvStore } from './kv';

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
  /** Подменяемое «сейчас» — чтобы тесты не спали. */
  now?: number;
}

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
}

/** Больше стольких ключей держать в памяти бессмысленно: чистим самые старые. */
const MAX_KEYS = 5_000;

const globalForLimit = globalThis as unknown as { __codesageRateLimit?: Map<string, number[]> };
const hits = globalForLimit.__codesageRateLimit ?? new Map<string, number[]>();
if (process.env.NODE_ENV !== 'production') globalForLimit.__codesageRateLimit = hits;

export function checkRateLimit(
  key: string,
  { limit, windowMs, now = Date.now() }: RateLimitOptions,
): RateLimitResult {
  const windowStart = now - windowMs;
  const recent = (hits.get(key) ?? []).filter((stamp) => stamp > windowStart);

  if (recent.length >= limit) {
    hits.set(key, recent);
    const oldest = recent[0] ?? now;
    return {
      ok: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
    };
  }

  recent.push(now);
  hits.set(key, recent);

  if (hits.size > MAX_KEYS) {
    const stale = [...hits.keys()].slice(0, Math.floor(MAX_KEYS / 10));
    for (const key of stale) hits.delete(key);
  }

  return { ok: true, remaining: Math.max(0, limit - recent.length), retryAfterSec: 0 };
}

/** Сброс состояния: нужен тестам и смене конфигурации. */
export function resetRateLimits(key?: string): void {
  if (key) hits.delete(key);
  else hits.clear();
}

export interface SharedRateLimitOptions extends RateLimitOptions {
  /** Подменяемое хранилище — для тестов; по умолчанию общий KV. */
  store?: KvStore;
}

/** Префикс ключей окна в Redis, чтобы не пересекаться с историей и квотой. */
const SHARED_KEY_PREFIX = 'codesage:ratelimit';

/**
 * Лимит по фиксированному окну через атомарный `INCRBY`.
 *
 * Ключ включает номер окна, поэтому TTL и сброс не требуют отдельных часов:
 * новое окно — новый ключ. На границе окна возможен короткий всплеск в два
 * лимита; для защиты платных роутов это приемлемо.
 */
export async function checkSharedRateLimit(
  key: string,
  options: SharedRateLimitOptions,
): Promise<RateLimitResult> {
  const { limit, windowMs, now = Date.now(), store = getKv() } = options;
  const bucket = Math.floor(now / windowMs);
  const windowKey = `${SHARED_KEY_PREFIX}:${key}:${bucket}`;
  const count = await store.incr(windowKey, 1, Math.ceil(windowMs / 1000));

  if (count <= limit) {
    return { ok: true, remaining: Math.max(0, limit - count), retryAfterSec: 0 };
  }

  const resetAt = (bucket + 1) * windowMs;
  return {
    ok: false,
    remaining: 0,
    retryAfterSec: Math.max(1, Math.ceil((resetAt - now) / 1000)),
  };
}

/**
 * Общий лимит с мягкой деградацией: если Redis недоступен, не роняем роут, а
 * откатываемся на лимит инстанса. Ошибку видно в логах.
 */
export async function safeCheckRateLimit(
  key: string,
  options: SharedRateLimitOptions,
): Promise<RateLimitResult> {
  try {
    return await checkSharedRateLimit(key, options);
  } catch (error: unknown) {
    console.warn('[RateLimit] KV недоступен, лимит считается на инстанс:', error);
    return checkRateLimit(key, options);
  }
}

/** IP клиента: за прокси Vercel первым идёт x-forwarded-for. */
export function getClientKey(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }

  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

/**
 * Cross-site подделка запроса: Origin/Referer должны указывать на тот же хост.
 * Запросы без Origin/Referer (серверные вызовы, скрипты, curl) не блокируем —
 * в них нет браузерной CSRF-модели, а лимит по IP всё равно работает.
 */
export function isSameOrigin(req: Request): boolean {
  const host = req.headers.get('host');
  if (!host) return false;

  const origin = req.headers.get('origin');
  if (origin) return sameHost(origin, host);

  const referer = req.headers.get('referer');
  if (referer) return sameHost(referer, host);

  return true;
}

function sameHost(url: string, host: string): boolean {
  try {
    return new URL(url).host === host;
  } catch {
    return false;
  }
}
