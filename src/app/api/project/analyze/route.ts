import { NextResponse } from 'next/server';
import { processProject } from '@/lib/core/pipeline';
import { createSession } from '@/lib/server/session-store';
import type { AnalyzeProjectRequest, AnalyzeProjectResponse } from '@/types/api';
import { randomUUID } from 'node:crypto';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as AnalyzeProjectRequest;

    if (!body.files || !Array.isArray(body.files)) {
      return NextResponse.json({ error: 'Invalid files' }, { status: 400 });
    }

    // Прогоняем через наше ядро
    const result = processProject(body);

    // Если детектор инъекций заблокировал проект
    if (result.blocked || !result.payload) {
      const response: AnalyzeProjectResponse = {
        success: false,
        blocked: true,
        blockReason: result.blockReason,
        blockedFile: result.blockedPath,
      };
      return NextResponse.json(response, { status: 403 });
    }

    // Создаем сессию
    const sessionId = randomUUID();
    createSession(sessionId, result.payload, result.skeleton, result.skeletonText);

    const response: AnalyzeProjectResponse = {
      success: true,
      blocked: false,
      skeletonText: result.skeletonText,
      masks: result.masks,
      estimatedTokens: result.payload.estimatedTokens,
      sessionId,
    };

    return NextResponse.json(response);
  } catch (error: unknown) {
    console.error('Analyze Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}