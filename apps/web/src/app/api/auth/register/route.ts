import { NextResponse } from 'next/server';

import { getDb } from '@/db';
import { users } from '@/db/schema';
import { validateEmail, validateName, validatePassword } from '@/lib/core/auth/validation';
import {
  SESSION_TTL_SEC,
  serializeSessionCookie,
} from '@/lib/core/auth/session-token';
import { databaseUnavailable, isUniqueViolation, readJson, tooManyRequests } from '@/lib/server/api-errors';
import { withUnlimitedPlan } from '@/lib/server/auth';
import { hashPassword } from '@/lib/server/password';
import { safeCheckRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';
import { SECURE_COOKIES, createSession, pruneSessions } from '@/lib/server/session';

/**
 * Регистрация: почта + пароль. Почту не подтверждаем письмом (в прототипе нет
 * рассылки), поэтому единственная защита от мусора — лимит запросов на IP.
 */

const RATE_LIMIT = Number(process.env.AUTH_RATE_LIMIT ?? 10);
const RATE_WINDOW_MS = 60_000;

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const limit = await safeCheckRateLimit(`auth:register:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });
  if (!limit.ok) {
    return tooManyRequests(`Слишком много попыток: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);
  }

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: 'Тело запроса должно быть JSON' }, { status: 400 });

  const email = validateEmail(typeof body.email === 'string' ? body.email : '');
  if (!email.ok) return NextResponse.json({ error: email.error }, { status: 400 });

  const password = validatePassword(typeof body.password === 'string' ? body.password : '');
  if (!password.ok) return NextResponse.json({ error: password.error }, { status: 400 });

  const name = validateName(typeof body.name === 'string' ? body.name : null);
  if (!name.ok) return NextResponse.json({ error: name.error }, { status: 400 });

  try {
    const passwordHash = await hashPassword(password.value);
    const db = getDb();

    const [user] = await db
      .insert(users)
      .values({ email: email.value, passwordHash, name: name.value })
      .returning({ id: users.id, email: users.email, name: users.name, plan: users.plan });

    if (!user) {
      return NextResponse.json({ error: 'Не удалось создать аккаунт' }, { status: 500 });
    }

    const session = await createSession(user.id);

    // Гигиена — не блокер: вход важнее, ошибку чистки только логируем.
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
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: 'Аккаунт с такой почтой уже есть — войдите.' },
        { status: 409 },
      );
    }

    return databaseUnavailable(error);
  }
}
