import { NextResponse } from 'next/server';

import { databaseUnavailable, readJson, tooManyRequests } from '@/lib/server/api-errors';
import { getSessionUser } from '@/lib/server/auth';
import { ClassError, createClass, listMyClasses } from '@/lib/server/classes';
import { safeCheckRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';

/**
 * Классы пользователя.
 *
 * GET — мои группы (роль, число участников, код приглашения: он нужен и
 * преподавателю для раздачи, и студенту, чтобы позвать однокурсника).
 * POST — создать класс; создатель становится преподавателем.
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

function unauthorized() {
  return NextResponse.json({ error: 'Нужен вход в аккаунт' }, { status: 401 });
}

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorized();

  try {
    return NextResponse.json({ classes: await listMyClasses(user.id) });
  } catch (error: unknown) {
    return databaseUnavailable(error);
  }
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const user = await getSessionUser(req);
  if (!user) return unauthorized();

  const limit = await safeCheckRateLimit(`classes:create:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: 60_000,
  });
  if (!limit.ok) return tooManyRequests(`Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: 'Тело запроса должно быть JSON' }, { status: 400 });

  try {
    const created = await createClass(user, {
      name: typeof body.name === 'string' ? body.name : '',
      description: typeof body.description === 'string' ? body.description : null,
    });

    return NextResponse.json({ class: created }, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof ClassError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: STATUS_BY_CODE[error.code] });
    }

    return databaseUnavailable(error);
  }
}
