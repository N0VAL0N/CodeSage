import { NextResponse } from 'next/server';
import { getOrRestoreSession } from '@/lib/server/session-store';
import { generateSmartPlan } from '@/lib/core/agent/plan-generator';
import type { PlanNextRequest, PlanNextResponse } from '@/types/api';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as PlanNextRequest;
    const { sessionId, project, doneSeqs, userTask } = body; // userTask приходит с фронтенда при первом запуске

    if (!sessionId) {
      return NextResponse.json({ error: 'sessionId обязателен' }, { status: 400 });
    }

    // getOrRestoreSession пересобирает сессию из клиентского конверта,
    // иначе на Vercel каждый запрос в новый инстанс отдавал 404.
    const session = getOrRestoreSession(sessionId, project);
    if (!session) return NextResponse.json({ error: 'Session not found' }, { status: 404 });

    let steps = session.planStore.getSteps(sessionId);

    // Если плана нет, и есть задача — генерируем умный план через LLM
    if (steps.length === 0 && userTask) {
      console.log('[Plan API] Генерация умного плана...');

      const generatedSteps = await generateSmartPlan(session.payload, userTask);

      // Сохраняем сгенерированные шаги в SQLite
      for (const step of generatedSteps) {
        session.planStore.createStep(
          sessionId,
          step.seq,
          step.title,
          step.instruction,
          step.type
        );
      }
      steps = session.planStore.getSteps(sessionId);
    }

    // Клиент помнит, какие шаги он закрыл: если сессия пересоздана, прогресс
    // восстановим по seq, чтобы план не начался с начала.
    if (doneSeqs && doneSeqs.length > 0) {
      const stale = steps.filter((step) => step.status !== 'done' && doneSeqs.includes(step.seq));
      for (const step of stale) {
        session.planStore.updateStep(step.id, 'done');
      }
      if (stale.length > 0) steps = session.planStore.getSteps(sessionId);
    }

    // Находим следующий невыполненный шаг
    const nextStep = steps.find((s) => s.status === 'pending' || s.status === 'active') || null;
    const total = steps.length;
    const current = nextStep ? nextStep.seq : total;

    const response: PlanNextResponse = {
      nextStep,
      progress: { current, total },
    };

    return NextResponse.json(response);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
