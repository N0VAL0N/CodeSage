import { NextResponse } from 'next/server';

import { getTrack } from '@codesage/content/curriculum';
import { generateSmartPlan } from '@/lib/core/agent/plan-generator';
import { hintLabelFor } from '@/lib/core/agent/tutor-logic';
import { nextStepOf, planProgress, planUnitView } from '@/lib/core/plan';
import { getPlanRepository } from '@/lib/server/plan-store';
import { getOrRestoreSession } from '@/lib/server/session-store';
import type { PlanNextRequest, PlanNextResponse } from '@/types/api';

/**
 * Следующий шаг плана.
 *
 * Порядок: план берём из KV (переживает холодный старт инстанса). Если плана
 * нет — собираем маршрут из репозитория контента. LLM вызывается только когда
 * пришла задача пользователя и её нужно адаптировать под проект; без задачи
 * один и тот же юнит даёт один и тот же план.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as PlanNextRequest;
    const { sessionId, project, doneSeqs, userTask, unitId, trackId } = body;

    if (!sessionId) {
      return NextResponse.json({ error: 'sessionId обязателен' }, { status: 400 });
    }

    const repository = getPlanRepository();
    let doc = await repository.getPlan(sessionId);

    if (!doc) {
      const session = userTask ? getOrRestoreSession(sessionId, project) : undefined;

      if (userTask && session) {
        try {
          const generated = await generateSmartPlan(session.payload, userTask);
          doc = await repository.startFromGenerated(sessionId, generated.steps, {
            trackId,
            goal: userTask,
          });
        } catch (error) {
          // Модель недоступна — это не повод оставить студента без плана.
          console.warn('[Plan API] Модель не собрала план, берём маршрут:', error);
        }
      }

      doc = doc ?? (await repository.startFromCurriculum(sessionId, { unitId, trackId }));
    } else {
      if (doneSeqs && doneSeqs.length > 0) {
        doc = (await repository.applyDoneSeqs(sessionId, doneSeqs)) ?? doc;
      }

      // Юнит закрыт целиком, а клиент уже знает следующий: начинаем новый план,
      // иначе сессия навсегда застряла бы на закрытом юните.
      if (!nextStepOf(doc) && unitId && unitId !== doc.unitId) {
        doc = await repository.startFromCurriculum(sessionId, {
          unitId,
          trackId: trackId ?? doc.trackId,
        });
      }
    }

    const nextStep = nextStepOf(doc);
    const track = getTrack(doc.trackId);

    const response: PlanNextResponse = {
      nextStep,
      progress: planProgress(doc),
      unit: planUnitView(doc),
      track: { id: track.id, title: track.title },
      source: doc.source,
      attempts: nextStep?.attempts ?? 0,
      hintLevel: nextStep?.hintLevel ?? 0,
      hint: hintLabelFor(nextStep?.hintLevel ?? 0),
    };

    return NextResponse.json(response);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
