import { NextResponse } from 'next/server';
import { processProject } from '@/lib/core/pipeline';
import { isValidSessionId } from '@/lib/server/chat-store';
import { createSession } from '@/lib/server/session-store';
import type { AnalyzeProjectRequest, AnalyzeProjectResponse } from '@/types/api';
import { randomUUID } from 'node:crypto';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as AnalyzeProjectRequest;

    if (!body.files || !Array.isArray(body.files)) {
      return NextResponse.json({ success: false, blocked: false, error: 'Invalid files' }, { status: 400 });
    }

    // Прогоняем через наше ядро
    const result = await processProject(body);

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

    // Ни один файл не разобрался из-за ошибок парсера: это не пустой проект,
    // а сбой — молча отдавать «пустой скелет» нельзя.
    if (result.skeleton.modules.length === 0 && result.failed.length > 0) {
      const response: AnalyzeProjectResponse = {
        success: false,
        blocked: false,
        error: 'Не удалось разобрать ни одного файла',
        failed: result.failed.slice(0, 5),
        skipped: result.skipped,
        parsedFiles: 0,
      };
      return NextResponse.json(response, { status: 422 });
    }

    // Обновление существующей сессии сохраняет тот же sessionId, а серверный
    // план/агент получают актуальный cachePrefix из свежих файлов песочницы.
    const sessionId = isValidSessionId(body.sessionId) ? body.sessionId : randomUUID();
    createSession(sessionId, result.payload, result.skeleton, result.skeletonText);

    const response: AnalyzeProjectResponse = {
      success: true,
      blocked: false,
      skeletonText: result.skeletonText,
      masks: result.masks,
      estimatedTokens: result.payload.estimatedTokens,
      sessionId,
      parsedFiles: result.skeleton.modules.length,
      skipped: result.skipped,
      failed: result.failed.length > 0 ? result.failed : undefined,
    };

    return NextResponse.json(response);
  } catch (error: unknown) {
    console.error('Analyze Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ success: false, blocked: false, error: message }, { status: 500 });
  }
}
