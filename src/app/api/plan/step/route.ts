import { NextResponse } from 'next/server';
import { getOrRestoreSession } from '@/lib/server/session-store';
import type { StepStatus } from '@/lib/core/types';
import type { ProjectEnvelope } from '@/types/api';

interface StepUpdateRequest {
  sessionId: string;
  stepId: string;
  status: StepStatus;
  result?: string | null;
  tokensUsed?: number;
  project?: ProjectEnvelope;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as StepUpdateRequest;
    const { sessionId, stepId, status, result, tokensUsed, project } = body;

    const session = getOrRestoreSession(sessionId, project);
    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }

    // Обновляем шаг в SQLite
    session.planStore.updateStep(stepId, status, result ?? null, tokensUsed ?? 0);
    const updatedStep = session.planStore.getStep(stepId);

    // Клиент перерисовывает план целиком, поэтому отдаём и список шагов
    return NextResponse.json({ step: updatedStep, steps: session.planStore.getSteps(sessionId) });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}