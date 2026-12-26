import { createHash, randomBytes } from 'node:crypto';

/**
 * Токен сессии: клиент хранит случайную строку, сервер — только её хэш.
 *
 * Почему так, а не JWT: выход из аккаунта и «удалить аккаунт» должны действовать
 * немедленно. Серверную сессию можно удалить одним DELETE, подписанный токен —
 * нельзя. Хэш вместо самого токена нужен, чтобы утечка дампа БД не давала войти.
 */

export const SESSION_COOKIE = 'codesage_session';

/** 30 дней: дольше — уже не «помнить меня», а забыть, что это чужой браузер. */
export const SESSION_TTL_SEC = 30 * 24 * 60 * 60;

/** 32 байта энтропии: перебор по такому пространству не имеет смысла. */
export function createSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Хэш в hex: по нему ищем сессию, сам токен в БД не попадает. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Достаёт токен из заголовка `Cookie`. Разбор ручной: роут не создаёт стор. */
export function readSessionCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;

  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;

    const name = part.slice(0, separator).trim();
    if (name !== SESSION_COOKIE) continue;

    const raw = part.slice(separator + 1).trim();
    if (raw.length === 0) return null;

    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }

  return null;
}

export interface SessionCookieOptions {
  maxAgeSec: number;
  /** Secure выключаем локально: по http://localhost браузер cookie не сохранит. */
  secure: boolean;
}

export function serializeSessionCookie(token: string, options: SessionCookieOptions): string {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(options.maxAgeSec))}`,
  ];

  if (options.secure) parts.push('Secure');

  return parts.join('; ');
}

/** Выход: тот же cookie с нулевым сроком жизни. */
export function serializeClearedSessionCookie(secure: boolean): string {
  return serializeSessionCookie('', { maxAgeSec: 0, secure });
}
