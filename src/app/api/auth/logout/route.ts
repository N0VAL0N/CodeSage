import { NextResponse } from 'next/server';

import {
  readSessionCookie,
  serializeClearedSessionCookie,
} from '@/lib/core/auth/session-token';
import { isSameOrigin } from '@/lib/server/rate-limit';
import { SECURE_COOKIES, deleteSession } from '@/lib/server/session';

/**
 * Выход: удаляем сессию в БД и гасим cookie. Ответ всегда 200 — «выйти» не
 * должно упираться в ошибку, даже если сессии уже нет.
 */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const token = readSessionCookie(req.headers.get('cookie'));

  if (token) {
    try {
      await deleteSession(token);
    } catch (error: unknown) {
      // Cookie всё равно гасим: иначе пользователь «застрянет» в браузере.
      console.warn('[Auth] Не удалось удалить сессию:', error);
    }
  }

  const response = NextResponse.json({ ok: true });
  response.headers.append('Set-Cookie', serializeClearedSessionCookie(SECURE_COOKIES));

  return response;
}
