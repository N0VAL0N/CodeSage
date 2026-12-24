import { NextResponse } from 'next/server';
import OpenAI from 'openai';
import { safeCheckRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';
import { budgetActor, type BudgetActor } from '@/lib/server/auth';
import {
  budgetExhaustedMessage,
  safeChargeBudget,
  safeReadBudget,
} from '@/lib/server/token-budget';
import { billableTokens, budgetResetSeconds, isBudgetExhausted } from '@/lib/core/agent/budget';
import type { DeepSeekUsage } from '@/lib/core/llm/client';
import { parseBrowserPlan } from '@/lib/ide/browser/plan';
import { SNAPSHOT_MAX_CHARS, STEP_MAX_CHARS } from '@/lib/ide/browser/protocol';
import {
  BROWSER_PLAN_SYSTEM,
  BROWSER_REPORT_SYSTEM,
  buildPlanPrompt,
  buildReportPrompt,
} from '@/lib/core/agent/browser-prompts';

/**
 * Два дешёвых вызова на сценарий: план (модель ставит шаги) и отчёт (модель
 * объясняет журнал). Между ними модели нет вовсе — шаги гоняет harness, поэтому
 * число кликов не влияет на стоимость.
 *
 * Всё, что приходит с клиента, обрезается здесь: длинный снимок или журнал — это
 * не наша проблема честности, а способ разорить владельца ключа.
 */
const PLAN_MAX_TOKENS = 700;
const REPORT_MAX_TOKENS = 400;
const MAX_LOG_LINES = 12;
/** Запросов в минуту с одного IP: сценарии дешевле чата, но не бесплатны. */
const RATE_LIMIT = Number(process.env.BROWSER_AGENT_RATE_LIMIT ?? 12);
const RATE_WINDOW_MS = 60_000;

let client: OpenAI | null = null;

function getDeepSeek(): OpenAI {
  if (!client) {
    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) throw new Error('DEEPSEEK_API_KEY не настроен на сервере');
    client = new OpenAI({ baseURL: 'https://api.deepseek.com', apiKey });
  }
  return client;
}

function clip(value: string, limit: number): string {
  return value.length > limit ? value.slice(0, limit) : value;
}

function asText(value: unknown, limit: number): string {
  return typeof value === 'string' ? clip(value.trim(), limit) : '';
}

/**
 * Списывает расход одного вызова из недельной квоты. Сценарий стоит двух вызовов
 * (план и отчёт) — оба обязаны попасть в тот же счётчик, что и чат: иначе
 * браузерный агент стал бы обходом лимита.
 */
async function chargeCall(
  response: OpenAI.Chat.Completions.ChatCompletion,
  actor: BudgetActor,
): Promise<void> {
  const usage = response.usage;
  if (!usage) return;

  const deepseek = usage as DeepSeekUsage;

  await safeChargeBudget(
    actor.key,
    billableTokens({
      promptTokens: usage.prompt_tokens,
      completionTokens: usage.completion_tokens,
      cacheHitTokens: deepseek.prompt_cache_hit_tokens ?? 0,
      cacheMissTokens: deepseek.prompt_cache_miss_tokens ?? 0,
    }),
    { plan: actor.plan },
  );
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const clientKey = getClientKey(req);
  const limit = await safeCheckRateLimit(clientKey, { limit: RATE_LIMIT, windowMs: RATE_WINDOW_MS });
  if (!limit.ok) {
    return NextResponse.json(
      { error: `Слишком много сценариев: не чаще ${RATE_LIMIT} в минуту` },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } },
    );
  }

  // Недельная квота общая со всеми LLM-роутами: сценарии — тоже платные вызовы.
  const budgetNow = Date.now();
  const actor = await budgetActor(req);
  const budget = await safeReadBudget(actor.key, { plan: actor.plan, now: budgetNow });

  if (budget && isBudgetExhausted(budget)) {
    return NextResponse.json(
      { error: budgetExhaustedMessage(budget, budgetNow) },
      {
        status: 429,
        headers: { 'Retry-After': String(budgetResetSeconds(budget, budgetNow)) },
      },
    );
  }

  try {
    const body = (await req.json()) as {
      mode?: unknown;
      task?: unknown;
      snapshot?: unknown;
      plan?: unknown;
      log?: unknown;
    };

    const task = asText(body.task, 400);
    if (!task) {
      return NextResponse.json({ error: 'task обязателен: что проверить' }, { status: 400 });
    }

    if (body.mode === 'plan') {
      const snapshot = asText(body.snapshot, SNAPSHOT_MAX_CHARS);
      if (!snapshot) {
        return NextResponse.json({ error: 'snapshot обязателен: сначала снимок DOM' }, { status: 400 });
      }

      const response = await getDeepSeek().chat.completions.create({
        model: 'deepseek-flash',
        messages: [
          { role: 'system', content: BROWSER_PLAN_SYSTEM },
          { role: 'user', content: buildPlanPrompt(task, snapshot) },
        ],
        temperature: 0,
        max_tokens: PLAN_MAX_TOKENS,
      });

      const content = response.choices[0].message.content ?? '';
      await chargeCall(response, actor);
      // Разбираем на сервере: клиент не должен доверять формату ответа модели.
      return NextResponse.json({ plan: parseBrowserPlan(content) });
    }

    if (body.mode === 'report') {
      const plan = asText(body.plan, 2_000);
      const log = Array.isArray(body.log)
        ? body.log
            .slice(0, MAX_LOG_LINES)
            .map((line) => asText(line, STEP_MAX_CHARS))
            .filter(Boolean)
        : [];

      if (!plan || log.length === 0) {
        return NextResponse.json({ error: 'нужны plan и log: без журнала отчёт не сделать' }, { status: 400 });
      }

      const response = await getDeepSeek().chat.completions.create({
        model: 'deepseek-flash',
        messages: [
          { role: 'system', content: BROWSER_REPORT_SYSTEM },
          { role: 'user', content: buildReportPrompt(task, plan, log) },
        ],
        temperature: 0.1,
        max_tokens: REPORT_MAX_TOKENS,
      });

      const report = (response.choices[0].message.content ?? '').trim();
      await chargeCall(response, actor);

      return NextResponse.json({ report });
    }

    return NextResponse.json({ error: 'mode должен быть plan или report' }, { status: 400 });
  } catch (error: unknown) {
    console.error('[Browser agent error]:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
