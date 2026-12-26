import { NextResponse } from 'next/server';

import { databaseUnavailable } from '@/lib/server/api-errors';
import { getSessionUser } from '@/lib/server/auth';
import { AssignmentError, getSubmissionReport } from '@/lib/server/assignments';

/**
 * Полный отчёт по одной сдаче: план агента, запросы, решение и результаты
 * скрытых тестов. Доступ — только преподавателю класса; студенту — 403, чужое
 * задание — 404 (членство проверяет `getAssignment`).
 */

const STATUS_BY_CODE: Record<AssignmentError['code'], number> = {
  invalid: 400,
  not_found: 404,
  forbidden: 403,
  locked: 409,
  unavailable: 503,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string; submissionId: string }> },
) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Нужен вход в аккаунт' }, { status: 401 });

  const { id, submissionId } = await params;
  if (!UUID.test(id) || !UUID.test(submissionId)) {
    return NextResponse.json({ error: 'Некорректный идентификатор' }, { status: 400 });
  }

  try {
    return NextResponse.json({
      submission: await getSubmissionReport(user.id, id, submissionId),
    });
  } catch (error: unknown) {
    if (error instanceof AssignmentError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: STATUS_BY_CODE[error.code] },
      );
    }

    return databaseUnavailable(error);
  }
}
