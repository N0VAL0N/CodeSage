import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { getDb } from '@/db';
import { users } from '@/db/schema';
import { SESSION_TTL_SEC, serializeSessionCookie } from '@/lib/core/auth/session-token';
import { normalizeEmail } from '@/lib/core/auth/validation';
import { databaseUnavailable, readJson, tooManyRequests } from '@/lib/server/api-errors';
import { withUnlimitedPlan } from '@/lib/server/auth';
import { verifyPassword } from '@/lib/server/password';
import { safeCheckRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';
import { SECURE_COOKIES, createSession, pruneSessions } from '@/lib/server/session';

/**
 * Вход. Текст ошибки один и тот же для «нет такой почты» и «неверный пароль»:
 * иначе форма превращается в проверялку существующих аккаунтов.
 *
 * Тайминг тоже выравниваем: для неизвестной почты всё равно считаем scrypt по
 * заглушке, чтобы ответ не отличался по скорости.
 */

const RATE_LIMIT = Number(process.env.AUTH_RATE_LIMIT ?? 10);
const RATE_WINDOW_MS = 60_000;

/** Валидная по форме, но заведомо неверная запись: scrypt отрабатывает полностью. */
const DUMMY_HASH = `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`;
const INVALID_CREDENTIALS = 'Неверная почта или пароль';

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const limit = await safeCheckRateLimit(`auth:login:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });
  if (!limit.ok) {
    return tooManyRequests(`Слишком много попыток: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);
  }

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: 'Тело запроса должно быть JSON' }, { status: 400 });

  const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !password) {
    return NextResponse.json({ error: 'Введите почту и пароль' }, { status: 400 });
  }

  try {
    const db = getDb();
    const user = await db.query.users.findFirst({
      where: eq(users.email, email),
      columns: { id: true, email: true, name: true, plan: true, passwordHash: true },
    });

    const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !valid) {
      return NextResponse.json({ error: INVALID_CREDENTIALS }, { status: 401 });
    }

    const session = await createSession(user.id);
    void pruneSessions().catch((error: unknown) => console.warn('[Auth] prune:', error));

    const response = NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        plan: withUnlimitedPlan(user, user.plan),
      },
    });
    response.headers.append(
      'Set-Cookie',
      serializeSessionCookie(session.token, { maxAgeSec: SESSION_TTL_SEC, secure: SECURE_COOKIES }),
    );

    return response;
  } catch (error: unknown) {
    return databaseUnavailable(error);
  }
}
