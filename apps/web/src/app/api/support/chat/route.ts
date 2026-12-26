import { NextResponse } from 'next/server';
import OpenAI from 'openai';

import { billableTokens, budgetResetSeconds, isBudgetExhausted } from '@/lib/core/agent/budget';
import { faqAnswer, parseSupportMessages } from '@/lib/support/chat';
import { SUPPORT_SYSTEM_PROMPT } from '@/lib/support/knowledge';
import { readJson, tooManyRequests } from '@/lib/server/api-errors';
import { budgetActor } from '@/lib/server/auth';
import { getClientKey, isSameOrigin, safeCheckRateLimit } from '@/lib/server/rate-limit';
import {
  budgetExhaustedMessage,
  safeChargeBudget,
  safeReadBudget,
} from '@/lib/server/token-budget';

/**
 * Бот поддержки: сначала детерминированный FAQ (ноль токенов), затем модель с
 * базой знаний из `src/lib/support/knowledge.ts`.
 *
 * Роут вызывает модель, поэтому повторяет правила агента: rate limit до звонка,
 * `safeReadBudget` до вызова и `safeChargeBudget` после — иначе через чат
 * поддержки можно было бы обойти недельную квоту токенов.
 */

const RATE_LIMIT = Number(process.env.SUPPORT_RATE_LIMIT ?? 20);
const MAX_TOKENS = Number(process.env.SUPPORT_MAX_TOKENS ?? 800);
const RATE_WINDOW_MS = 60_000;

/** `deepseek-flash` включает thinking по умолчанию — для коротких ответов это лишний расход. */
type SupportRequest = OpenAI.Chat.ChatCompletionCreateParamsNonStreaming & {
  thinking: { type: 'enabled' | 'disabled' };
};

type DeepSeekUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
};

let client: OpenAI | null = null;

/** Ленивый клиент: без ключа роут отвечает понятной ошибкой, а не падает на импорте. */
function getDeepSeek(): OpenAI {
  if (!client) {
    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) throw new Error('DEEPSEEK_API_KEY не настроен на сервере');
    client = new OpenAI({ baseURL: 'https://api.deepseek.com', apiKey });
  }
  return client;
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const limit = await safeCheckRateLimit(`support:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });
  if (!limit.ok) {
    return tooManyRequests(
      `Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`,
      limit.retryAfterSec,
    );
  }

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: 'Тело запроса должно быть JSON' }, { status: 400 });

  const messages = parseSupportMessages(body.messages);
  if (!messages) {
    return NextResponse.json(
      { error: 'Нужен вопрос пользователя: сообщение до 2000 символов.' },
      { status: 400 },
    );
  }

  // Совпадение с базой знаний отвечает сразу и не тратит квоту.
  const quick = faqAnswer(messages);
  if (quick) return NextResponse.json({ answer: quick, source: 'faq' });

  const now = Date.now();
  const actor = await budgetActor(req);
  const budget = await safeReadBudget(actor.key, { plan: actor.plan, now });

  if (budget && isBudgetExhausted(budget)) {
    return NextResponse.json(
      { error: budgetExhaustedMessage(budget, now) },
      { status: 429, headers: { 'Retry-After': String(budgetResetSeconds(budget, now)) } },
    );
  }

  if (!process.env.DEEPSEEK_API_KEY) {
    return NextResponse.json(
      {
        error:
          'Чат поддержки не настроен: на сервере нет DEEPSEEK_API_KEY. Опишите вопрос — база знаний продолжает отвечать на частые вопросы.',
        code: 'support_unavailable',
      },
      { status: 503 },
    );
  }

  try {
    const request: SupportRequest = {
      model: 'deepseek-flash',
      messages: [
        { role: 'system', content: SUPPORT_SYSTEM_PROMPT },
        ...messages.map((message) => ({ role: message.role, content: message.content })),
      ],
      temperature: 0.2,
      max_tokens: Number.isFinite(MAX_TOKENS) && MAX_TOKENS > 0 ? MAX_TOKENS : 800,
      thinking: { type: 'disabled' },
    };

    const response = await getDeepSeek().chat.completions.create(request);
    const answer = response.choices[0]?.message.content?.trim() ?? '';

    const usage = response.usage as unknown as DeepSeekUsage | null | undefined;
    if (usage) {
      const tokens = billableTokens({
        promptTokens: usage.prompt_tokens ?? 0,
        completionTokens: usage.completion_tokens ?? 0,
        cacheHitTokens: usage.prompt_cache_hit_tokens ?? 0,
        cacheMissTokens: usage.prompt_cache_miss_tokens ?? 0,
      });

      // Квота списывается по факту: промахи кэша и ответ модели, попадания — нет.
      await safeChargeBudget(actor.key, tokens, { plan: actor.plan, now: Date.now() });
    }

    if (answer.length === 0) {
      return NextResponse.json(
        { error: 'Модель вернула пустой ответ. Попробуйте переформулировать вопрос.' },
        { status: 502 },
      );
    }

    return NextResponse.json({ answer, source: 'model' });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);

    if (/DEEPSEEK_API_KEY/.test(message)) {
      return NextResponse.json(
        { error: 'Чат поддержки не настроен: на сервере нет DEEPSEEK_API_KEY.' },
        { status: 503 },
      );
    }

    console.error('[Support] Не удалось получить ответ:', error);
    return NextResponse.json({ error: 'Модель недоступна: попробуйте позже.' }, { status: 502 });
  }
}
