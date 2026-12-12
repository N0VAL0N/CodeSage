import { NextResponse } from 'next/server';

import { getSessionUser } from '@/lib/server/auth';

/**
 * Кто вошёл. Интерфейс спрашивает это на `/home` и в сайдбаре, поэтому ответ
 * дешёвый: одна строка сессии, без подсчётов и соединений.
 *
 * `dbReady` — честный флаг для UI: без `DATABASE_URL` формы входа показываем с
 * пояснением, а не «неверная почта или пароль» после нажатия.
 */
export async function GET(req: Request) {
  const user = await getSessionUser(req);

  return NextResponse.json(
    { user, dbReady: Boolean(process.env.DATABASE_URL) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
