import { describe, expect, it } from 'vitest';

import {
  SESSION_COOKIE,
  createSessionToken,
  hashSessionToken,
  readSessionCookie,
  serializeClearedSessionCookie,
  serializeSessionCookie,
} from '../session-token';

describe('токен сессии', () => {
  it('случаен: два вызова дают разные токены', () => {
    const first = createSessionToken();
    const second = createSessionToken();
    expect(first).not.toBe(second);
    expect(first.length).toBeGreaterThan(30);
  });

  it('хэш детерминирован и не равен токену', () => {
    const token = createSessionToken();
    const hash = hashSessionToken(token);

    expect(hash).toBe(hashSessionToken(token));
    expect(hash).toHaveLength(64);
    expect(hash).not.toContain(token);
  });
});

describe('readSessionCookie', () => {
  it('находит нужную cookie среди других', () => {
    const header = `theme=dark; ${SESSION_COOKIE}=abc.def; other=1`;
    expect(readSessionCookie(header)).toBe('abc.def');
  });

  it('возвращает null, если cookie нет или она пустая', () => {
    expect(readSessionCookie(null)).toBeNull();
    expect(readSessionCookie('theme=dark')).toBeNull();
    expect(readSessionCookie(`${SESSION_COOKIE}=`)).toBeNull();
  });

  it('декодирует значение', () => {
    expect(readSessionCookie(`${SESSION_COOKIE}=a%2Fb`)).toBe('a/b');
  });
});

describe('serializeSessionCookie', () => {
  it('ставит httpOnly, SameSite=Lax и срок жизни', () => {
    const value = serializeSessionCookie('token', { maxAgeSec: 3600, secure: false });

    expect(value).toContain(`${SESSION_COOKIE}=token`);
    expect(value).toContain('HttpOnly');
    expect(value).toContain('SameSite=Lax');
    expect(value).toContain('Max-Age=3600');
    expect(value).toContain('Path=/');
    expect(value).not.toContain('Secure');
  });

  it('в проде добавляет Secure', () => {
    expect(serializeSessionCookie('token', { maxAgeSec: 3600, secure: true })).toContain('Secure');
  });

  it('выход гасит cookie нулевым сроком', () => {
    expect(serializeClearedSessionCookie(false)).toContain('Max-Age=0');
  });
});
