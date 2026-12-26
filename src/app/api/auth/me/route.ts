import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { getDb } from '@/db';
import { users } from '@/db/schema';
import { canGenerateTasks } from '@/lib/billing/plan';
import { validateEmail, validateName, validatePassword } from '@/lib/core/auth/validation';
import {
  databaseUnavailable,
  isUniqueViolation,
  readJson,
  tooManyRequests,
} from '@/lib/server/api-errors';
import { getSessionUser, withUnlimitedPlan } from '@/lib/server/auth';
import { hashPassword, verifyPassword } from '@/lib/server/password';
import { safeCheckRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';
import { safeReadTaskQuota } from '@/lib/server/task-quota';

/**
 * Кто вошёл. Интерфейс спрашивает это на `/home` и в сайдбаре, поэтому ответ
 * дешёвый: одна строка сессии, без подсчётов и соединений.
 *
 * `dbReady` — честный флаг для UI: без `DATABASE_URL` формы входа показываем с
 * пояснением, а не «неверная почта или пароль» после нажатия.
 *
 * Остаток генераций задач читается здесь же: профилю нужен и тариф, и счётчик,
 * а второй роут означал бы второй запрос к `sessions`. KV-чтение дешевле, чем
 * дублирующая проверка сессии.
 */
export async function GET(req: Request) {
  const user = await getSessionUser(req);
  // Остаток нужен Pro/Team: Free/Standard личную генерацию не получают.
  const taskQuota =
    user && canGenerateTasks(user.plan)
      ? await safeReadTaskQuota(user.id, { plan: user.plan })
      : null;

  return NextResponse.json(
    { user, dbReady: Boolean(process.env.DATABASE_URL), taskQuota },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

const PROFILE_RATE_LIMIT = Number(process.env.AUTH_RATE_LIMIT ?? 10);

/**
 * Редактирование аккаунта: имя, почта и пароль.
 *
 * Смена почты или пароля требует текущий пароль: сессия живёт 30 дней, и без
 * этого украденный ноутбук позволял бы молча забрать аккаунт. Имя меняется без
 * пароля — это не чувствительное поле.
 */
export async function PATCH(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const limit = await safeCheckRateLimit(`auth:profile:${getClientKey(req)}`, {
    limit: PROFILE_RATE_LIMIT,
    windowMs: 60_000,
  });
  if (!limit.ok) {
    return tooManyRequests(
      `Слишком много попыток: не чаще ${PROFILE_RATE_LIMIT} в минуту`,
      limit.retryAfterSec,
    );
  }

  const sessionUser = await getSessionUser(req);
  if (!sessionUser) return NextResponse.json({ error: 'Нужен вход в аккаунт' }, { status: 401 });

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: 'Тело запроса должно быть JSON' }, { status: 400 });

  const name = validateName(typeof body.name === 'string' ? body.name : null);
  if (!name.ok) return NextResponse.json({ error: name.error }, { status: 400 });

  const email = validateEmail(typeof body.email === 'string' ? body.email : '');
  if (!email.ok) return NextResponse.json({ error: email.error }, { status: 400 });

  const nextPasswordRaw = typeof body.newPassword === 'string' ? body.newPassword : '';
  const nextPassword = nextPasswordRaw.length > 0 ? validatePassword(nextPasswordRaw) : null;
  if (nextPassword && !nextPassword.ok) {
    return NextResponse.json({ error: nextPassword.error }, { status: 400 });
  }

  try {
    const db = getDb();
    const row = await db.query.users.findFirst({
      where: eq(users.id, sessionUser.id),
      columns: { id: true, email: true, name: true, plan: true, passwordHash: true },
    });
    if (!row) return NextResponse.json({ error: 'Аккаунт не найден' }, { status: 404 });

    const emailChanged = row.email !== email.value;
    const passwordChanged = Boolean(nextPassword?.ok);

    if (emailChanged || passwordChanged) {
      const currentPassword =
        typeof body.currentPassword === 'string' ? body.currentPassword : '';
      const valid = currentPassword.length > 0
        ? await verifyPassword(currentPassword, row.passwordHash ?? '')
        : false;

      if (!valid) {
        return NextResponse.json(
          { error: 'Для смены почты или пароля введите текущий пароль.' },
          { status: 401 },
        );
      }
    }

    const patch: { email?: string; name?: string | null; passwordHash?: string } = {};
    if (emailChanged) patch.email = email.value;
    if (row.name !== name.value) patch.name = name.value;
    if (passwordChanged && nextPassword?.ok) {
      patch.passwordHash = await hashPassword(nextPassword.value);
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: 'Нет изменений для сохранения.' }, { status: 400 });
    }

    const [updated] = await db
      .update(users)
      .set(patch)
      .where(eq(users.id, sessionUser.id))
      .returning({ id: users.id, email: users.email, name: users.name, plan: users.plan });

    if (!updated) return NextResponse.json({ error: 'Аккаунт не найден' }, { status: 404 });

    const taskQuota = canGenerateTasks(sessionUser.plan)
      ? await safeReadTaskQuota(sessionUser.id, { plan: sessionUser.plan })
      : null;

    return NextResponse.json(
      {
        user: {
          id: updated.id,
          email: updated.email,
          name: updated.name,
          plan: withUnlimitedPlan(updated, updated.plan),
        },
        dbReady: true,
        taskQuota,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error: unknown) {
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: 'Аккаунт с такой почтой уже есть.' },
        { status: 409 },
      );
    }

    return databaseUnavailable(error);
  }
}
