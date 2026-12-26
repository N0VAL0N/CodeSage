import { isUnlimitedIdentity } from '@/lib/billing/plan';
import type { BudgetPlan } from '@/lib/core/agent/budget';
import { readSessionCookie } from '@/lib/core/auth/session-token';
import { getClientKey } from '@/lib/server/rate-limit';
import { findSessionUser, type SessionUser } from '@/lib/server/session';

/**
 * «Кто это» для роутов: сессия → пользователь, иначе гость.
 *
 * До этого блока бюджет считался по IP: один студент за NAT съедал квоту всего
 * класса, а после входа тариф из БД вообще не участвовал. Теперь ключ квоты —
 * `user:<id>`, и только у гостей остаётся IP.
 *
 * БД не должна быть обязательной для демо: если `DATABASE_URL` не задан или
 * Postgres недоступен, роут работает как раньше — гостем. Ошибку пишем один раз,
 * чтобы логи не превращались в поток.
 */

export type { SessionUser } from '@/lib/server/session';

/** Тариф гостя. */
export const GUEST_PLAN: BudgetPlan = 'free';

/**
 * Внутренний безлимит по env `CODESAGE_UNLIMITED_USERS` (id или почты через
 * запятую). Применяется поверх тарифа из БД и не требует миграции: убрали из
 * env — вернулся прежний тариф.
 */
export function withUnlimitedPlan<T extends string>(
  user: { id: string; email: string },
  plan: T,
): T | 'unlimited' {
  return isUnlimitedIdentity(user, process.env.CODESAGE_UNLIMITED_USERS) ? 'unlimited' : plan;
}

let warnedAboutDb = false;

function warnOnce(message: string, error: unknown): void {
  if (warnedAboutDb) return;
  warnedAboutDb = true;
  console.warn(message, error);
}

/**
 * Локальная заглушка: `CODESAGE_DEV_USER_ID` позволяет проверить активацию ключа
 * и квоту без формы входа. В продакшене переменная игнорируется полностью —
 * иначе это была бы дыра «войти одним заголовком».
 */
function devUser(): SessionUser | null {
  if (process.env.NODE_ENV === 'production') return null;

  const id = process.env.CODESAGE_DEV_USER_ID?.trim();
  if (!id) return null;

  const user = { id, email: 'dev@localhost', name: 'Локальная проверка' };
  return { ...user, plan: withUnlimitedPlan(user, 'free') };
}

export async function getSessionUser(req: Request): Promise<SessionUser | null> {
  const token = readSessionCookie(req.headers.get('cookie'));

  if (token) {
    try {
      const user = await findSessionUser(token);
      if (user) return { ...user, plan: withUnlimitedPlan(user, user.plan) };
    } catch (error: unknown) {
      warnOnce('[Auth] Сессия недоступна (проверь DATABASE_URL):', error);
    }
  }

  return devUser();
}

/** Ключ квоты и тариф: вошедший — по аккаунту, гость — по IP. */
export interface BudgetActor {
  key: string;
  plan: BudgetPlan;
}

export async function budgetActor(req: Request): Promise<BudgetActor> {
  const user = await getSessionUser(req);

  if (user) return { key: `user:${user.id}`, plan: user.plan };

  return { key: `ip:${getClientKey(req)}`, plan: GUEST_PLAN };
}
