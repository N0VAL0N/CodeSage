import { NextResponse } from 'next/server';

import { billableTokens, budgetResetSeconds, isBudgetExhausted } from '@/lib/core/agent/budget';
import { agentPlanView, samePlanTask } from '@/lib/core/agent/global-plan';
import { generateSmartPlan } from '@/lib/core/agent/plan-generator';
import { checkAssignmentRequest } from '@/lib/classes/assignment-logic';
import { TUTOR_ONLY_MESSAGE, isTutorOnlyContext } from '@/lib/core/profiles';
import { isPlanExhausted, type PlanDocument } from '@/lib/core/plan';
import { getSessionUser, GUEST_PLAN } from '@/lib/server/auth';
import { AssignmentError, loadAssignmentForAgent } from '@/lib/server/assignments';
import { isValidSessionId } from '@/lib/server/chat-store';
import { getAgentPlanRepository } from '@/lib/server/plan-store';
import { safeCheckRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';
import { getOrRestoreSession } from '@/lib/server/session-store';
import {
  budgetExhaustedMessage,
  safeChargeBudget,
  safeReadBudget,
} from '@/lib/server/token-budget';
import type { ProjectEnvelope } from '@/types/api';
import type { AgentPlanRequest, AgentPlanResponse } from '@/types/api';

/**
 * Общий план агента.
 *
 * Модель вызывается **один раз** на задачу: `ensure` сначала смотрит в KV и
 * только при отсутствии плана генерирует его. `advance` и `reset` — дешёвые
 * операции над тем же документом, без токенов.
 *
 * План хранится под префиксом `agent-plan:` — учебный маршрут `/api/plan/*`
 * остаётся отдельным.
 */

const RATE_LIMIT = Number(process.env.AGENT_PLAN_RATE_LIMIT ?? 10);
const RATE_WINDOW_MS = 60_000;
const MAX_TASK_CHARS = 2_000;

async function rateLimit(req: Request): Promise<NextResponse | null> {
  const limit = await safeCheckRateLimit(`agent-plan:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });

  if (limit.ok) return null;

  return NextResponse.json(
    { error: `Слишком много запросов плана: не чаще ${RATE_LIMIT} в минуту` },
    { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } },
  );
}

async function resolveAssignment(
  req: Request,
  assignmentId: unknown,
): Promise<
  | { ok: true; policy: Awaited<ReturnType<typeof loadAssignmentForAgent>>['policy'] | null }
  | { ok: false; response: NextResponse }
> {
  if (typeof assignmentId !== 'string' || assignmentId.length === 0) {
    return { ok: true, policy: null };
  }

  const user = await getSessionUser(req);
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Режим задания доступен после входа' },
        { status: 401 },
      ),
    };
  }

  try {
    const assignment = await loadAssignmentForAgent(user.id, assignmentId);
    return { ok: true, policy: assignment.policy };
  } catch (error: unknown) {
    if (error instanceof AssignmentError) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: error.message, code: error.code },
          { status: error.code === 'not_found' ? 404 : 403 },
        ),
      };
    }

    console.error('[Agent Plan] Задание недоступно:', error);
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'База данных недоступна: режим задания временно выключен' },
        { status: 503 },
      ),
    };
  }
}

/** GET: прочитать план без генерации. */
export async function GET(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const limited = await rateLimit(req);
  if (limited) return limited;

  const sessionId = new URL(req.url).searchParams.get('sessionId');
  if (!isValidSessionId(sessionId)) {
    return NextResponse.json({ error: 'sessionId обязателен и должен быть UUID' }, { status: 400 });
  }

  try {
    const doc = await getAgentPlanRepository().getPlan(sessionId);
    const response: AgentPlanResponse = { plan: doc ? agentPlanView(doc) : null };
    return NextResponse.json(response);
  } catch (error: unknown) {
    console.warn('[Agent Plan] KV недоступен:', error);
    return NextResponse.json({ plan: null });
  }
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const limited = await rateLimit(req);
  if (limited) return limited;

  let body: AgentPlanRequest;
  try {
    body = (await req.json()) as AgentPlanRequest;
  } catch {
    return NextResponse.json({ error: 'Некорректный JSON' }, { status: 400 });
  }

  if (!isValidSessionId(body.sessionId)) {
    return NextResponse.json({ error: 'sessionId обязателен и должен быть UUID' }, { status: 400 });
  }

  // Режим задания: агентский план не генерируется и не двигается — там только наставник.
  if (isTutorOnlyContext({ assignmentId: body.assignmentId })) {
    return NextResponse.json({ error: TUTOR_ONLY_MESSAGE, code: 'tutor_only' }, { status: 403 });
  }

  const repository = getAgentPlanRepository();
  const sessionId = body.sessionId;

  if (body.action === 'advance') {
    if (typeof body.stepId !== 'string' || body.stepId.length === 0) {
      return NextResponse.json({ error: 'stepId обязателен для advance' }, { status: 400 });
    }

    try {
      const outcome = await repository.updateStep(sessionId, body.stepId, {
        status: 'done',
        result: typeof body.result === 'string' ? body.result : null,
      });

      if (!outcome) {
        return NextResponse.json({ error: 'Шаг не найден в плане сессии' }, { status: 404 });
      }

      const response: AgentPlanResponse = { plan: agentPlanView(outcome.doc) };
      return NextResponse.json(response);
    } catch (error: unknown) {
      console.warn('[Agent Plan] Не удалось обновить шаг:', error);
      return NextResponse.json({ error: 'KV недоступен: план не обновлён' }, { status: 503 });
    }
  }

  if (body.action === 'reset') {
    try {
      await repository.reset(sessionId);
      const response: AgentPlanResponse = { plan: null };
      return NextResponse.json(response);
    } catch (error: unknown) {
      console.warn('[Agent Plan] Не удалось сбросить план:', error);
      return NextResponse.json({ error: 'KV недоступен: план не сброшен' }, { status: 503 });
    }
  }

  if (body.action !== 'ensure') {
    return NextResponse.json({ error: 'action: ensure | advance | reset' }, { status: 400 });
  }

  const task = typeof body.task === 'string' ? body.task.trim().slice(0, MAX_TASK_CHARS) : '';

  // 1. План уже есть — модель не зовём вообще.
  // Исключение: все шаги плана закрыты, а пользователь написал новую задачу.
  // Тогда этапы новой задачи дописываются к плану, иначе канвас навсегда
  // замирал на «выполнено N из N» и новое сообщение не давало нового пункта.
  let existing: PlanDocument | null = null;
  try {
    existing = await repository.getPlan(sessionId);
  } catch (error: unknown) {
    console.warn('[Agent Plan] KV недоступен, план не прочитать:', error);
  }

  if (existing && (!isPlanExhausted(existing) || samePlanTask(existing.goal, task))) {
    const response: AgentPlanResponse = { plan: agentPlanView(existing), created: false };
    return NextResponse.json(response);
  }

  if (!task) {
    return NextResponse.json({ error: 'task обязателен: по нему строится план' }, { status: 400 });
  }

  const project =
    body.project && typeof body.project.skeletonText === 'string'
      ? (body.project as ProjectEnvelope)
      : undefined;
  const session = getOrRestoreSession(sessionId, project);
  if (!session) {
    return NextResponse.json(
      { error: 'Сессия не найдена: передайте project.skeletonText для восстановления' },
      { status: 400 },
    );
  }

  // 2. Режим задания: проверка членства и анти-оффтоп до платного вызова.
  const assignment = await resolveAssignment(req, body.assignmentId);
  if (!assignment.ok) return assignment.response;

  if (assignment.policy) {
    const verdict = checkAssignmentRequest(task, {
      title: assignment.policy.title,
      description: assignment.policy.description,
    });

    if (!verdict.ok) {
      return NextResponse.json(
        { error: verdict.reason, code: verdict.code },
        { status: 422 },
      );
    }
  }

  const user = await getSessionUser(req);
  const actor = user
    ? { key: `user:${user.id}`, plan: user.plan }
    : { key: `ip:${getClientKey(req)}`, plan: GUEST_PLAN };
  const budgetNow = Date.now();

  // 3. Квота до вызова модели. В режиме задания токены не списываются —
  // подписка вуза покрывает работы над заданиями.
  if (!assignment.policy) {
    const budget = await safeReadBudget(actor.key, { plan: actor.plan, now: budgetNow });
    if (budget && isBudgetExhausted(budget)) {
      return NextResponse.json(
        { error: budgetExhaustedMessage(budget, budgetNow), budget },
        {
          status: 429,
          headers: { 'Retry-After': String(budgetResetSeconds(budget, budgetNow)) },
        },
      );
    }
  }

  // 4. Один вызов модели на задачу.
  let generated: Awaited<ReturnType<typeof generateSmartPlan>>;
  try {
    generated = await generateSmartPlan(session.payload, task);
  } catch (error: unknown) {
    console.error('[Agent Plan] Планировщик недоступен:', error);
    return NextResponse.json(
      { error: 'Не удалось построить план: проверьте DEEPSEEK_API_KEY и повторите запрос' },
      { status: 502 },
    );
  }

  let doc: PlanDocument;
  let created = true;

  try {
    // Гонка двух первых запросов: второй не перезаписывает уже сохранённый план.
    const raced = await repository.getPlan(sessionId);
    if (raced && (!isPlanExhausted(raced) || samePlanTask(raced.goal, task))) {
      doc = raced;
      created = false;
    } else if (raced) {
      doc =
        (await repository.appendGenerated(sessionId, generated.steps, { goal: task })) ?? raced;
      created = true;
    } else {
      doc = await repository.startFromGenerated(sessionId, generated.steps, { goal: task });
      created = true;
    }
  } catch (error: unknown) {
    console.error('[Agent Plan] Не удалось сохранить план в KV:', error);
    return NextResponse.json({ error: 'KV недоступен: план не сохранён' }, { status: 503 });
  }

  const charged = assignment.policy
    ? null
    : await safeChargeBudget(actor.key, billableTokens(generated.usage), {
        plan: actor.plan,
        now: Date.now(),
      });

  const response: AgentPlanResponse = {
    plan: agentPlanView(doc),
    created,
    ...(generated.usage ? { usage: generated.usage } : {}),
    ...(charged ? { budget: charged } : {}),
  };

  return NextResponse.json(response);
}


