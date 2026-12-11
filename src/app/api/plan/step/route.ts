import { NextResponse } from 'next/server';

import { planProgress, planUnitView } from '@/lib/core/plan';
import { getPlanRepository } from '@/lib/server/plan-store';
import type { PlanStepRequest, PlanStepResponse } from '@/types/api';

/**
 * Обновление шага плана. Закрытие идемпотентно: повторный `done` не начисляет
 * XP второй раз (клиент может переотправить запрос после перезагрузки), а
 * план приходит из KV, поэтому переживает смену инстанса.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as PlanStepRequest;
    const { sessionId, stepId, status, result, tokensUsed } = body;

    if (!sessionId || !stepId) {
      return NextResponse.json({ error: 'sessionId и stepId обязательны' }, { status: 400 });
    }

    const repository = getPlanRepository();
    const outcome = await repository.updateStep(sessionId, stepId, {
      status,
      result: result ?? null,
      tokensUsed: tokensUsed ?? 0,
    });

    if (!outcome) {
      return NextResponse.json({ error: 'Шаг не найден в плане сессии' }, { status: 404 });
    }

    const response: PlanStepResponse = {
      step: outcome.step,
      steps: outcome.doc.steps,
      awardedXp: outcome.awardedXp,
      progress: planProgress(outcome.doc),
      unit: planUnitView(outcome.doc),
    };

    return NextResponse.json(response);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
