import { and, eq, gt, lt } from 'drizzle-orm';

import { getDb } from '@/db';
import { sessions } from '@/db/schema';
import {
  SESSION_TTL_SEC,
  createSessionToken,
  hashSessionToken,
} from '@/lib/core/auth/session-token';
import { budgetPlanFromDb } from '@/lib/billing/plan';
import type { BudgetPlan } from '@/lib/core/agent/budget';

/**
 * Серверные сессии в Postgres.
 *
 * Таблица `sessions` хранит только хэш токена: браузер носит сам токен в
 * httpOnly-cookie, сервер сравнивает хэш. Выход — `DELETE` по хэшу, удаление
 * аккаунта уносит сессии каскадом (`onDelete: 'cascade'`).
 *
 * Драйвер `neon-http` не умеет интерактивные транзакции, поэтому здесь только
 * одиночные запросы — их и достаточно: сессия создаётся одной строкой.
 */

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  plan: BudgetPlan;
}

/** Secure-cookie только в проде: по http://localhost браузер такую не сохранит. */
export const SECURE_COOKIES = process.env.NODE_ENV === 'production';

export interface CreatedSession {
  token: string;
  expiresAt: Date;
}

export async function createSession(userId: string, now: number = Date.now()): Promise<CreatedSession> {
  const db = getDb();
  const token = createSessionToken();
  const expiresAt = new Date(now + SESSION_TTL_SEC * 1000);

  await db.insert(sessions).values({
    tokenHash: hashSessionToken(token),
    userId,
    expiresAt,
  });

  return { token, expiresAt };
}

/**
 * Пользователь по токену. Просроченную сессию отдаём как «нет входа» — чистить
 * её отдельным запросом на каждый рендер не нужно, для этого есть `pruneSessions`.
 */
export async function findSessionUser(token: string, now: number = Date.now()): Promise<SessionUser | null> {
  const db = getDb();

  const row = await db.query.sessions.findFirst({
    where: and(
      eq(sessions.tokenHash, hashSessionToken(token)),
      gt(sessions.expiresAt, new Date(now)),
    ),
    with: { user: true },
  });

  if (!row || !row.user) return null;

  return {
    id: row.user.id,
    email: row.user.email,
    name: row.user.name,
    plan: budgetPlanFromDb(row.user.plan),
  };
}

export async function deleteSession(token: string): Promise<void> {
  const db = getDb();
  await db.delete(sessions).where(eq(sessions.tokenHash, hashSessionToken(token)));
}

/** Гигиена: удалить истёкшие сессии. Вызывается при входе, ошибки не критичны. */
export async function pruneSessions(now: number = Date.now()): Promise<void> {
  const db = getDb();
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date(now)));
}
