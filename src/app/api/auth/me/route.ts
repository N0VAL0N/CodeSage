import { NextResponse } from 'next/server';

import { getSessionUser } from '@/lib/server/auth';
import { safeReadTaskQuota } from '@/lib/server/task-quota';

/**
 * Кто вошёл. Интерфейс спрашивает это на `/home` и в сайдбаре, поэтому ответ
 * дешёвый: одна строка сессии, без подсчётов и соединений.
 *
 * `dbReady` — честный флаг для UI: без `DATABASE_URL` формы входа показываем с
 * пояснением, а не «неверная почта или пароль» после нажатия.
 *
 * Остаток генераций задач читается здесь же: профилю нужен и тариф, и счётчик,
 * а второй роут означал бы второй запрос к `sessions`. KV-чтение дешевле, чем
 * дублирующая проверка сессии.
 */
export async function GET(req: Request) {
  const user = await getSessionUser(req);
  const taskQuota = user ? await safeReadTaskQuota(user.id, { plan: user.plan }) : null;

  return NextResponse.json(
    { user, dbReady: Boolean(process.env.DATABASE_URL), taskQuota },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
