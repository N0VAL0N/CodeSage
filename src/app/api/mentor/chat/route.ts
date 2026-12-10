import { getOrRestoreSession } from '@/lib/server/session-store';
import { askMentorStream, type DeepSeekUsage } from '@/lib/core/llm/client';
import { checkRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';
import type { MentorChatRequest } from '@/types/api';

/** Наставник — интерактивный чат, поэтому лимит мягче, чем у агента, но он есть. */
const RATE_LIMIT = Number(process.env.MENTOR_CHAT_RATE_LIMIT ?? 30);
const RATE_WINDOW_MS = 60_000;
/** Больше такого сообщения — уже не вопрос, а зря потраченные токены. */
const MAX_MESSAGE_CHARS = 4_000;

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return new Response('Запрос пришёл с чужого источника', { status: 403 });
  }

  const limit = checkRateLimit(getClientKey(req), { limit: RATE_LIMIT, windowMs: RATE_WINDOW_MS });
  if (!limit.ok) {
    return new Response(`Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`, {
      status: 429,
      headers: { 'Retry-After': String(limit.retryAfterSec) },
    });
  }

  try {
    const body = (await req.json()) as MentorChatRequest;
    
    if (!body.sessionId || !body.message) {
      return new Response('Missing sessionId or message', { status: 400 });
    }

    if (body.message.length > MAX_MESSAGE_CHARS) {
      return new Response(`Сообщение слишком длинное (>${MAX_MESSAGE_CHARS} символов)`, { status: 413 });
    }

    const session = getOrRestoreSession(body.sessionId, body.project);
    if (!session) {
      return new Response('Session not found', { status: 404 });
    }

    // Получаем текущий шаг, если передан ID
    let step = null;
    if (body.stepId) {
      step = session.planStore.getStep(body.stepId);
    }

    // Получаем стрим от DeepSeek
    const stream = await askMentorStream(session.payload, step, body.message);

    // Формируем SSE
    const encoder = new TextEncoder();
    const readable = new ReadableStream({
      async start(controller) {
        try {
          for await (const chunk of stream) {
            const content = chunk.choices[0]?.delta?.content || '';
            if (content) {
              controller.enqueue(encoder.encode(`event: message\ndata: ${JSON.stringify({ text: content })}\n\n`));
            }
            
            // Если пришли данные об использовании токенов (в самом конце)
            if (chunk.usage) {
              const usage = chunk.usage as unknown as DeepSeekUsage;
              controller.enqueue(encoder.encode(`event: usage\ndata: ${JSON.stringify({
                promptTokens: usage.prompt_tokens,
                completionTokens: usage.completion_tokens,
                cacheHitTokens: usage.prompt_cache_hit_tokens,
                cacheMissTokens: usage.prompt_cache_miss_tokens,
              })}\n\n`));
            }
          }
          controller.enqueue(encoder.encode(`event: done\ndata: {}\n\n`));
        } catch (err: unknown) {
          controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ message: err instanceof Error ? err.message : 'Stream error' })}\n\n`));
        } finally {
          controller.close();
        }
      },
    });

    return new Response(readable, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
      },
    });
  } catch (error: unknown) {
    console.error('Chat Error:', error);
    return new Response(error instanceof Error ? error.message : 'Unknown error', { status: 500 });
  }
}