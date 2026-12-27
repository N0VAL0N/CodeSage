import { NextResponse } from 'next/server';

import { buildClassDashboard } from '@/lib/classes/dashboard';
import { databaseUnavailable } from '@/lib/server/api-errors';
import { getSessionUser } from '@/lib/server/auth';
import { AssignmentError, getClassReports } from '@/lib/server/assignments';
import { ClassError, getMyClass } from '@/lib/server/classes';

/**
 * Дашборд преподавателя по классу.
 *
 * Метрики считаются из БД: шапка класса, студенты, задания и сдачи. Скрытые
 * тесты и чужие отчёты сюда не попадают — только агрегаты и последние сдачи.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CLASS_ERROR_STATUS: Record<ClassError['code'], number> = {
  invalid: 400,
  not_found: 404,
  already_member: 409,
  code_conflict: 500,
  license_required: 403,
  no_seats: 409,
};

const ASSIGNMENT_ERROR_STATUS: Record<AssignmentError['code'], number> = {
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
    const info = await getMyClass(user.id, id);
    if (info.role !== 'teacher') {
      return NextResponse.json(
        { error: 'Дашборд доступен только преподавателю класса.', code: 'forbidden' },
        { status: 403 },
      );
    }

    const reports = await getClassReports(user.id, id);
    const dashboard = buildClassDashboard({
      class: info,
      students: reports.students,
      assignments: reports.assignments,
    });

    return NextResponse.json({ dashboard }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: unknown) {
    if (error instanceof ClassError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: CLASS_ERROR_STATUS[error.code] },
      );
    }
    if (error instanceof AssignmentError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: ASSIGNMENT_ERROR_STATUS[error.code] },
      );
    }

    return databaseUnavailable(error);
  }
}
