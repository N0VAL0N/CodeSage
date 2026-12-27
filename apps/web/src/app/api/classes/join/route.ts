import { NextResponse } from 'next/server';

import { databaseUnavailable, readJson, tooManyRequests } from '@/lib/server/api-errors';
import { getSessionUser } from '@/lib/server/auth';
import { ClassError, joinClass } from '@/lib/server/classes';
import { safeCheckRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';

/**
 * Вход в класс по коду приглашения.
 *
 * Код вводит человек, поэтому нормализация (`ABCD-EFGH` → `ABCDEFGH`) и понятные
 * отказы живут в `src/lib/classes/logic.ts`: роут только маппит их в статусы.
 */

const RATE_LIMIT = Number(process.env.CLASSES_RATE_LIMIT ?? 30);

const STATUS_BY_CODE: Record<ClassError['code'], number> = {
  invalid: 400,
  not_found: 404,
  already_member: 409,
  code_conflict: 500,
  license_required: 403,
  no_seats: 409,
};

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Нужен вход в аккаунт' }, { status: 401 });

  const limit = await safeCheckRateLimit(`classes:join:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: 60_000,
  });
  if (!limit.ok) return tooManyRequests(`Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: 'Тело запроса должно быть JSON' }, { status: 400 });

  try {
    const joined = await joinClass(user.id, typeof body.code === 'string' ? body.code : '');
    return NextResponse.json({ class: joined });
  } catch (error: unknown) {
    if (error instanceof ClassError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: STATUS_BY_CODE[error.code] });
    }

    return databaseUnavailable(error);
  }
}
