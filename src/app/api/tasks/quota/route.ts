import { NextResponse } from 'next/server';

import type { BudgetPlan } from '@/lib/core/agent/budget';
import { nextResetAt } from '@/lib/core/agent/budget';
import { canGenerateTasks } from '@/lib/billing/plan';
import { getSessionUser } from '@/lib/server/auth';
import {
  freeDailyTasksLimit,
  safeReadTaskQuota,
  type TaskQuotaState,
} from '@/lib/server/task-quota';

/**
 * Остаток генераций задач на сегодня.
 *
 * Личная генерация есть только на тарифе Generator; Free/Pro получают 403 до
 * вызова модели. Если KV недоступен, отдаём `degraded: true` и полный лимит:
 * генерация в этом случае тоже работает без счётчика, поэтому интерфейс не
 * должен врать про «0 осталось».
 */

function fallback(plan: BudgetPlan): TaskQuotaState {
  const limit = plan === 'generator' ? null : freeDailyTasksLimit();

  return {
    plan,
    limit,
    used: 0,
    remaining: limit,
    resetAt: nextResetAt(Date.now()),
    unlimited: limit === null,
  };
}

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Нужен вход в аккаунт' }, { status: 401 });

  if (!canGenerateTasks(user.plan)) {
    return NextResponse.json(
      {
        error: 'Генерация задач доступна на тарифе Generator.',
        code: 'generator_required',
      },
      { status: 403 },
    );
  }

  const quota = await safeReadTaskQuota(user.id, { plan: user.plan });

  if (!quota) {
    return NextResponse.json(
      { ...fallback(user.plan), degraded: true },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  return NextResponse.json(quota, { headers: { 'Cache-Control': 'no-store' } });
}
