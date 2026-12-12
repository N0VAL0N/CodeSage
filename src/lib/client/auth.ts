/**
 * Общий клиентский кэш «кто вошёл».
 *
 * `/api/auth/me` делает запрос к `sessions` в Postgres. На странице профиля его
 * спрашивают и сайдбар, и сама панель, а на главной — ещё и приветствие. Без
 * кэша это три одинаковых запроса к БД на один переход. Здесь все компоненты
 * делят один in-flight-промис и короткий TTL, поэтому на страницу остаётся один
 * запрос, а после активации ключа или выхода кэш сбрасывается явно.
 */

export interface TaskQuotaInfo {
  plan: string;
  limit: number | null;
  used: number;
  remaining: number | null;
  resetAt: number;
  unlimited: boolean;
  degraded?: boolean;
}

export interface MeResponse {
  user: { id?: string; email: string; name: string | null; plan: string } | null;
  dbReady: boolean;
  /** Остаток генераций задач; считается в том же запросе, без второй сессии. */
  taskQuota?: TaskQuotaInfo | null;
}

const TTL_MS = 60_000;

let cached: MeResponse | null = null;
let cachedAt = 0;
let inFlight: Promise<MeResponse> | null = null;

export function getCachedMe(): MeResponse | null {
  return cached;
}

export function setCachedMe(value: MeResponse): void {
  cached = value;
  cachedAt = Date.now();
  inFlight = null;
}

export function invalidateMe(): void {
  cached = null;
  cachedAt = 0;
  inFlight = null;
}

export async function fetchMe(options: { force?: boolean } = {}): Promise<MeResponse> {
  if (!options.force && cached && Date.now() - cachedAt < TTL_MS) {
    return cached;
  }

  if (!inFlight) {
    inFlight = fetch('/api/auth/me', { cache: 'no-store' })
      .then((response) => response.json() as Promise<MeResponse>)
      .then((data) => {
        setCachedMe(data);
        return data;
      })
      .catch(() => {
        const fallback: MeResponse = { user: null, dbReady: false };
        setCachedMe(fallback);
        return fallback;
      })
      .finally(() => {
        inFlight = null;
      });
  }

  return inFlight;
}
