import { NextResponse } from 'next/server';
import {
  MAX_STORED_MESSAGES,
  clearSessionMemory,
  isValidSessionId,
  loadFacts,
  loadTurnHistory,
} from '@/lib/server/chat-store';
import { safeCheckRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';

/**
 * Облачная память агента для клиента: восстановить диалог после перезагрузки
 * и очистить его по кнопке «новый чат».
 *
 * Роут читающий, но всё равно за одним origin и лимитом: sessionId — это
 * единственный секрет сессии, чужие домены не должны перебирать его через API.
 */

/** Страницу открывают чаще, чем шлют сообщения, поэтому лимит мягче, чем у LLM. */
const RATE_LIMIT = Number(process.env.AGENT_HISTORY_RATE_LIMIT ?? 60);
const RATE_WINDOW_MS = 60_000;

async function guard(req: Request): Promise<NextResponse | null> {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const limit = await safeCheckRateLimit(getClientKey(req), { limit: RATE_LIMIT, windowMs: RATE_WINDOW_MS });
  if (!limit.ok) {
    return NextResponse.json(
      { error: `Слишком много запросов: не чаще ${RATE_LIMIT} в минуту` },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } },
    );
  }

  return null;
}

/** sessionId живёт в query: тела у GET/DELETE нет, а ключ Redis собирается из него. */
function sessionIdFrom(req: Request): string | null {
  const id = new URL(req.url).searchParams.get('sessionId');
  return isValidSessionId(id) ? id : null;
}

export async function GET(req: Request) {
  const blocked = await guard(req);
  if (blocked) return blocked;

  const sessionId = sessionIdFrom(req);
  if (!sessionId) {
    return NextResponse.json({ error: 'sessionId обязателен (6-64 символа [A-Za-z0-9_-])' }, { status: 400 });
  }

  try {
    const [messages, facts] = await Promise.all([
      loadTurnHistory(sessionId),
      loadFacts(sessionId),
    ]);

    return NextResponse.json(
      { sessionId, messages, facts, limit: MAX_STORED_MESSAGES },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error: unknown) {
    console.error('[Agent History Error]:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function DELETE(req: Request) {
  const blocked = await guard(req);
  if (blocked) return blocked;

  const sessionId = sessionIdFrom(req);
  if (!sessionId) {
    return NextResponse.json({ error: 'sessionId обязателен' }, { status: 400 });
  }

  try {
    await clearSessionMemory(sessionId);
    return NextResponse.json({ ok: true, sessionId });
  } catch (error: unknown) {
    console.error('[Agent History Clear Error]:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
