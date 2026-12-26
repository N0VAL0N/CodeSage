import { NextResponse } from 'next/server';

import { databaseUnavailable } from '@/lib/server/api-errors';
import { getSessionUser } from '@/lib/server/auth';
import { AssignmentError, getAssignment } from '@/lib/server/assignments';

/**
 * Одно задание: стартовые файлы для участника класса, скрытые тесты — только
 * преподавателю. Членство проверяет `getAssignment`, чужое задание — 404.
 */

const STATUS_BY_CODE: Record<AssignmentError['code'], number> = {
  invalid: 400,
  not_found: 404,
  forbidden: 403,
  locked: 409,
  unavailable: 503,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser(_req);
  if (!user) return NextResponse.json({ error: 'Нужен вход в аккаунт' }, { status: 401 });

  const { id } = await params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: 'Некорректный идентификатор задания' }, { status: 400 });
  }

  try {
    return NextResponse.json({ assignment: await getAssignment(user.id, id) });
  } catch (error: unknown) {
    if (error instanceof AssignmentError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: STATUS_BY_CODE[error.code] });
    }

    return databaseUnavailable(error);
  }
}
