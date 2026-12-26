import { NextResponse } from 'next/server';

import { databaseUnavailable } from '@/lib/server/api-errors';
import { getSessionUser } from '@/lib/server/auth';
import { AssignmentError, getClassReports } from '@/lib/server/assignments';

/**
 * Отчёты преподавателя по классу.
 *
 * GET отдаёт все задания, всех студентов и статусы сдач. Скрытые тесты сюда не
 * попадают: только итог проверки и id сдачи для запроса полного отчёта.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS_BY_CODE: Record<AssignmentError['code'], number> = {
  invalid: 400,
  not_found: 404,
  forbidden: 403,
  locked: 409,
  unavailable: 503,
};

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Нужен вход в аккаунт' }, { status: 401 });

  const { id } = await params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: 'Некорректный идентификатор класса' }, { status: 400 });
  }

  try {
    return NextResponse.json(
      { reports: await getClassReports(user.id, id) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error: unknown) {
    if (error instanceof AssignmentError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: STATUS_BY_CODE[error.code] });
    }

    return databaseUnavailable(error);
  }
}
