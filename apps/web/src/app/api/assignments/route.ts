import { NextResponse } from 'next/server';

import { databaseUnavailable, readJson, tooManyRequests } from '@/lib/server/api-errors';
import { getSessionUser } from '@/lib/server/auth';
import {
  AssignmentError,
  createAssignment,
  listMyAssignments,
} from '@/lib/server/assignments';
import { safeCheckRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';

/**
 * Задания класса.
 *
 * GET — задания всех моих классов (преподаватель видит сдачи, студент — свой
 * статус). POST — создать задание: только преподаватель класса.
 */

const RATE_LIMIT = Number(process.env.CLASSES_RATE_LIMIT ?? 30);

const STATUS_BY_CODE: Record<AssignmentError['code'], number> = {
  invalid: 400,
  not_found: 404,
  forbidden: 403,
  locked: 409,
  unavailable: 503,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Нужен вход в аккаунт' }, { status: 401 });

  const classId = new URL(req.url).searchParams.get('classId') ?? undefined;
  if (classId !== undefined && !UUID.test(classId)) {
    return NextResponse.json({ error: 'Некорректный идентификатор класса' }, { status: 400 });
  }

  try {
    return NextResponse.json({ assignments: await listMyAssignments(user.id, classId) });
  } catch (error: unknown) {
    return databaseUnavailable(error);
  }
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Нужен вход в аккаунт' }, { status: 401 });

  const limit = await safeCheckRateLimit(`assignments:create:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: 60_000,
  });
  if (!limit.ok) {
    return tooManyRequests(`Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);
  }

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: 'Тело запроса должно быть JSON' }, { status: 400 });

  const classId = typeof body.classId === 'string' ? body.classId : '';
  if (!UUID.test(classId)) {
    return NextResponse.json({ error: 'Выберите класс, в котором вы преподаватель' }, { status: 400 });
  }

  try {
    const created = await createAssignment(user.id, {
      classId,
      title: typeof body.title === 'string' ? body.title : '',
      description: body.description,
      stack: body.stack,
      starterFiles: body.starterFiles,
      hiddenTests: body.hiddenTests,
      allowCreateFiles: body.allowCreateFiles,
      allowMultipleSubmissions: body.allowMultipleSubmissions,
    });

    return NextResponse.json({ assignment: created }, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof AssignmentError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: STATUS_BY_CODE[error.code] });
    }

    return databaseUnavailable(error);
  }
}
