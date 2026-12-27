import { NextResponse } from "next/server";

import { databaseUnavailable } from "@/lib/server/api-errors";
import { getSessionUser } from "@/lib/server/auth";
import { listOwnedLicenses } from "@/lib/server/licenses";

/**
 * Лицензии владельца: вид, места и срок.
 *
 * Отдельный роут, а не поле в `/api/auth/me`: «кто я» спрашивают сайдбар и
 * главная на каждом переходе, а лицензия нужна только профилю и классу. Здесь
 * два запроса к БД (лицензии + выданные ключи), поэтому держим их вне
 * общего дешёвого ответа.
 */
export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход в аккаунт" }, { status: 401 });

  try {
    const licenses = await listOwnedLicenses(user.id);
    return NextResponse.json(
      { licenses, active: licenses.find((license) => license.active) ?? null },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error: unknown) {
    return databaseUnavailable(error);
  }
}
