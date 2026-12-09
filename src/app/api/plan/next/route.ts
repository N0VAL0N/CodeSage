import { NextResponse } from 'next/server';
import { getOrRestoreSession } from '@/lib/server/session-store';
import type { PlanNextRequest, PlanNextResponse } from '@/types/api';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as PlanNextRequest;
    
    const session = getOrRestoreSession(body.sessionId, body.project);
    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }

    // Для MVP: если плана нет, создаем демо-шаги
    let steps = session.planStore.getSteps(body.sessionId);
    
    if (steps.length === 0) {
      session.planStore.createStep(body.sessionId, 1, 'Первичный анализ', 'Изучи скелет проекта и найди главные компоненты.', 'read');
      session.planStore.createStep(body.sessionId, 2, 'Поиск уязвимостей', 'Проверь, нет ли N+1 запросов или утечек памяти.', 'debug');

      // Сессия могла быть пересоздана на другом инстансе: восстанавливаем прогресс клиента.
      const doneSeqs = Array.isArray(body.doneSeqs) ? body.doneSeqs : [];
      for (const seq of doneSeqs) {
        const target = session.planStore.getSteps(body.sessionId).find((s) => s.seq === seq);
        if (target && target.status !== 'done') {
          session.planStore.updateStep(target.id, 'done');
        }
      }

      steps = session.planStore.getSteps(body.sessionId);
    }

    const nextStep = steps.find((s) => s.status === 'pending' || s.status === 'active') || null;
    const total = steps.length;
    const current = nextStep ? nextStep.seq : total;

    const response: PlanNextResponse = {
      nextStep,
      progress: { current, total },
    };

    return NextResponse.json(response);
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}