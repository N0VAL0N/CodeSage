import { NextResponse } from 'next/server';

import { databaseUnavailable, readJson, tooManyRequests } from '@/lib/server/api-errors';
import { getSessionUser } from '@/lib/server/auth';
import {
  AssignmentError,
  listSubmissions,
  submitAssignment,
} from '@/lib/server/assignments';
import { safeCheckRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';

/**
 * Сдачи задания.
 *
 * POST — студент сдаёт снимок своих файлов; повторная сдача перезаписывает.
 * GET — преподаватель видит список работ (имя, статус, время).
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

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Нужен вход в аккаунт' }, { status: 401 });

  const { id } = await params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: 'Некорректный идентификатор задания' }, { status: 400 });
  }

  try {
    return NextResponse.json({ submissions: await listSubmissions(user.id, id) });
  } catch (error: unknown) {
    if (error instanceof AssignmentError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: STATUS_BY_CODE[error.code] });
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

  const limit = await safeCheckRateLimit(`assignments:submit:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: 60_000,
  });
  if (!limit.ok) {
    return tooManyRequests(`Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);
  }

  const { id } = await params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: 'Некорректный идентификатор задания' }, { status: 400 });
  }

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: 'Тело запроса должно быть JSON' }, { status: 400 });

  try {
    const saved = await submitAssignment(user.id, id, body.files, body.report);

    // Скрытые тесты — единственная причина, по которой сдача не засчитывается.
    // Код теста не отдаём: только имя и сообщение матчера.
    if (saved.status === 'failed') {
      const failed = saved.tests.filter((test) => test.status === 'failed');
      return NextResponse.json(
        {
          error: failed.length > 0
            ? `Скрытые тесты не прошли: ${failed.length} из ${saved.tests.length}. ${failed[0]?.message ?? ''}`.trim()
            : 'Скрытые тесты не прошли: сдача не засчитана.',
          code: 'tests_failed',
          assignment: saved,
          passed: false,
          status: saved.status,
          tests: saved.tests,
        },
        { status: 422 },
      );
    }

    return NextResponse.json(
      {
        assignment: saved,
        passed: true,
        status: saved.status,
        tests: saved.tests,
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    if (error instanceof AssignmentError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: STATUS_BY_CODE[error.code] });
    }

    return databaseUnavailable(error);
  }
}
