import { NextResponse } from 'next/server';

import { databaseUnavailable, readJson, tooManyRequests } from '@/lib/server/api-errors';
import { getSessionUser } from '@/lib/server/auth';
import { ClassError, createClassKey, listClassKeys } from '@/lib/server/classes';
import { safeCheckRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';

/**
 * Личные ключи учеников класса: «Имя» + «Ключ».
 *
 * GET — список ключей класса и остаток мест лицензии (только преподаватель).
 * POST — выдать новый ключ: `{ name }` → ключ, который ученик введёт в профиле.
 * Код, лицензия и класс выбираются на сервере; клиент присылает только имя.
 */

const RATE_LIMIT = Number(process.env.CLASSES_RATE_LIMIT ?? 30);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS_BY_CODE: Record<ClassError['code'], number> = {
  invalid: 400,
  not_found: 404,
  already_member: 409,
  code_conflict: 500,
  license_required: 403,
  no_seats: 409,
};

function badId() {
  return NextResponse.json({ error: 'Некорректный идентификатор класса' }, { status: 400 });
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Нужен вход в аккаунт' }, { status: 401 });

  const { id } = await params;
  if (!UUID.test(id)) return badId();

  try {
    return NextResponse.json(await listClassKeys(user.id, id), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error: unknown) {
    if (error instanceof ClassError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: STATUS_BY_CODE[error.code] },
      );
    }

    return databaseUnavailable(error);
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Нужен вход в аккаунт' }, { status: 401 });

  const { id } = await params;
  if (!UUID.test(id)) return badId();

  const limit = await safeCheckRateLimit(`classes:keys:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: 60_000,
  });
  if (!limit.ok) {
    return tooManyRequests(`Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);
  }

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: 'Тело запроса должно быть JSON' }, { status: 400 });

  try {
    const created = await createClassKey(user, id, typeof body.name === 'string' ? body.name : '');
    return NextResponse.json(created, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof ClassError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: STATUS_BY_CODE[error.code] },
      );
    }

    return databaseUnavailable(error);
  }
}
