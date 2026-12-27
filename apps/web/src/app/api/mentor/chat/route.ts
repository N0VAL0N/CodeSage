import { buildStudentDynamicPrompt, hintLabelFor } from '@/lib/core/agent/tutor-logic';
import { askMentorStream, type DeepSeekUsage } from '@/lib/core/llm/client';
import {
  budgetExhaustedMessage,
  safeChargeBudget,
  safeReadBudget,
} from '@/lib/server/token-budget';
import { billableTokens, budgetResetSeconds, isBudgetExhausted } from '@/lib/core/agent/budget';
import { budgetActor, getSessionUser } from '@/lib/server/auth';
import { AssignmentError, loadAssignmentForAgent } from '@/lib/server/assignments';
import { getPlanRepository } from '@/lib/server/plan-store';
import { safeCheckRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';
import { getOrRestoreSession } from '@/lib/server/session-store';
import type { MentorChatRequest } from '@/types/api';

/** Наставник — интерактивный чат, поэтому лимит мягче, чем у агента, но он есть. */
const RATE_LIMIT = Number(process.env.MENTOR_CHAT_RATE_LIMIT ?? 30);
const RATE_WINDOW_MS = 60_000;
/** Больше такого сообщения — уже не вопрос, а зря потраченные токены. */
const MAX_MESSAGE_CHARS = 4_000;
/** Код студента в промпт уходит куском: полный файл не нужен, чтобы задать вопрос. */
const MAX_CODE_CHARS = 6_000;
const MAX_ERROR_CHARS = 500;

/**
 * Режим задания класса.
 *
 * Клиент присылает только id задания — членство в классе проверяет сервер, до
 * платного вызова модели. Возвращает либо отказ (401/403/404/503), либо признак
 * «работаем в режиме задания»: там недельная квота не списывается.
 */
async function checkAssignmentAccess(
  req: Request,
  assignmentId: string | null,
): Promise<{ denied: Response } | { inAssignment: boolean }> {
  if (!assignmentId) return { inAssignment: false };

  const user = await getSessionUser(req);
  if (!user) {
    return { denied: new Response('Режим задания доступен после входа', { status: 401 }) };
  }

  try {
    await loadAssignmentForAgent(user.id, assignmentId);
  } catch (error: unknown) {
    if (error instanceof AssignmentError) {
      return {
        denied: new Response(error.message, {
          status: error.code === 'not_found' ? 404 : 403,
        }),
      };
    }

    console.error('[Mentor] Задание недоступно:', error);
    return {
      denied: new Response('База данных недоступна: режим задания временно выключен', {
        status: 503,
      }),
    };
  }

  return { inAssignment: true };
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return new Response('Запрос пришёл с чужого источника', { status: 403 });
  }

  const clientKey = getClientKey(req);
  const limit = await safeCheckRateLimit(clientKey, { limit: RATE_LIMIT, windowMs: RATE_WINDOW_MS });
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

    // Режим задания: членство в классе проверяем до модели, квоту не трогаем.
    const access = await checkAssignmentAccess(req, body.assignmentId ?? null);
    if ('denied' in access) return access.denied;
    const inAssignment = access.inAssignment;

    // Недельная квота общая с агентом: наставник и агент тратят один бюджет.
    // Ключ — аккаунт, если пользователь вошёл, иначе IP (см. `src/lib/server/auth.ts`).
    // В режиме задания квота не действует: границы держат политика файлов и анти-оффтоп.
    const budgetNow = Date.now();
    const actor = await budgetActor(req);

    if (!inAssignment) {
      const budget = await safeReadBudget(actor.key, { plan: actor.plan, now: budgetNow });

      if (budget && isBudgetExhausted(budget)) {
        return new Response(budgetExhaustedMessage(budget, budgetNow), {
          status: 429,
          headers: { 'Retry-After': String(budgetResetSeconds(budget, budgetNow)) },
        });
      }
    }

    const session = getOrRestoreSession(body.sessionId, body.project);
    if (!session) {
      return new Response('Session not found', { status: 404 });
    }

    // Обращение к наставнику по шагу — это и есть попытка: она хранится на шаге
    // плана (KV) и определяет уровень подсказки 1–5.
    const repository = getPlanRepository();
    const attempt = body.stepId ? await repository.recordAttempt(body.sessionId, body.stepId) : null;

    const attempts = attempt?.attempts ?? 1;
    const hintLevel = attempt?.hintLevel ?? 1;

    const tutorDynamic = buildStudentDynamicPrompt(
      typeof body.code === 'string' ? body.code.slice(0, MAX_CODE_CHARS) : '',
      attempts,
      typeof body.error === 'string' ? body.error.slice(0, MAX_ERROR_CHARS) : undefined,
      { nextStepTitle: attempt?.nextStepTitle ?? null },
    );

    const stream = await askMentorStream(session.payload, attempt?.step ?? null, body.message, {
      tutorDynamic,
    });

    const attemptEvent = JSON.stringify({
      stepId: body.stepId ?? null,
      attempts,
      hintLevel,
      hint: hintLabelFor(hintLevel),
      exhausted: attempt?.exhausted ?? false,
      nextStepTitle: attempt?.nextStepTitle ?? null,
    });

    const encoder = new TextEncoder();
    const readable = new ReadableStream({
      async start(controller) {
        try {
          controller.enqueue(encoder.encode(`event: attempt\ndata: ${attemptEvent}\n\n`));

          for await (const chunk of stream) {
            const delta = chunk.choices[0]?.delta as
              | { content?: string | null; reasoning_content?: string | null }
              | undefined;

            if (delta?.reasoning_content) {
              controller.enqueue(
                encoder.encode(
                  `event: reasoning\ndata: ${JSON.stringify({ text: delta.reasoning_content })}\n\n`,
                ),
              );
            }

            const content = delta?.content || '';
            if (content) {
              controller.enqueue(encoder.encode(`event: message\ndata: ${JSON.stringify({ text: content })}\n\n`));
            }

            // Если пришли данные об использовании токенов (в самом конце)
            if (chunk.usage) {
              const usage = chunk.usage as unknown as DeepSeekUsage;
              const counters = {
                promptTokens: usage.prompt_tokens ?? 0,
                completionTokens: usage.completion_tokens ?? 0,
                cacheHitTokens: usage.prompt_cache_hit_tokens ?? 0,
                cacheMissTokens: usage.prompt_cache_miss_tokens ?? 0,
              };

              controller.enqueue(encoder.encode(`event: usage\ndata: ${JSON.stringify({
                promptTokens: usage.prompt_tokens,
                completionTokens: usage.completion_tokens,
                cacheHitTokens: usage.prompt_cache_hit_tokens,
                cacheMissTokens: usage.prompt_cache_miss_tokens,
              })}\n\n`));

              // Квоту списываем по факту: заголовки уже отправлены, поэтому
              // остаток уходит отдельным событием SSE.
              // В режиме задания квота не тратится: шкала в панели не нужна, поэтому
              // явно говорим клиенту «бюджета нет», чтобы старый остаток не висел.
              const charged = inAssignment
                ? null
                : await safeChargeBudget(actor.key, billableTokens(counters), {
                    plan: actor.plan,
                    now: Date.now(),
                  });

              if (inAssignment) {
                controller.enqueue(encoder.encode('event: budget\ndata: null\n\n'));
              } else if (charged) {
                controller.enqueue(
                  encoder.encode(`event: budget\ndata: ${JSON.stringify(charged)}\n\n`),
                );
              }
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
