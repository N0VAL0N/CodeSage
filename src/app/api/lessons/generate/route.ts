import { NextResponse } from 'next/server';
import OpenAI from 'openai';

import { checkTeacherGenerationPrompt } from '@/lib/classes/assignment-logic';
import {
  billableTokens,
  budgetResetSeconds,
  isBudgetExhausted,
} from '@/lib/core/agent/budget';
import { databaseUnavailable, readJson, tooManyRequests } from '@/lib/server/api-errors';
import { getSessionUser } from '@/lib/server/auth';
import { getClassRole } from '@/lib/server/classes';
import { checkRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';
import {
  budgetExhaustedMessage,
  safeChargeBudget,
  safeReadBudget,
} from '@/lib/server/token-budget';

/**
 * Генератор черновика задания для преподавателя.
 *
 * Роут платный, поэтому повторяет правила остальных LLM-роутов: same-origin,
 * сессия, проверка роли в классе, rate limit и дневная квота. Клиент не может
 * генерировать задания «в никуда»: `classId` проверяется по `class_members`.
 */

const RATE_LIMIT = Number(process.env.LESSONS_RATE_LIMIT ?? 10);
const RATE_WINDOW_MS = 60_000;
const MAX_PROMPT_CHARS = 600;
const MAX_CODE_CHARS = 40_000;
const MAX_TESTS_CHARS = 4_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SYSTEM_PROMPT = `Ты — методист CodeSage и генератор учебных заданий по JavaScript/TypeScript/React.
Ты создаёшь задачи для студентов, а не код для продакшена.

Правила:
- Только программирование: компоненты, функции, алгоритмы, работа с данными.
- Не пиши полные приложения: один файл с намеренной ошибкой или пропуском.
- Без внешних библиотек, кроме React.
- Код должен быть компилируемым TypeScript/TSX и экспортировать функции, которые проверяют тесты.
- Тесты — синхронные выражения с expect из Vitest-подобного API: toBe, toEqual, toContain, toHaveLength, toThrow.
- Не используй DOM, fetch, таймеры, асинхронность и импорты npm-пакетов в тестах.
- Верни СТРОГО JSON без markdown и без пояснений:
{
  "title": "Название до 80 символов",
  "description": "Что нужно сделать: 1-2 предложения",
  "code": "Стартовый TypeScript/TSX с ошибкой",
  "tests": ["expect(add(1, 2)).toBe(3)", "expect(add(0, 0)).toBe(0)"]
}`;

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

interface GeneratedTask {
  title: string;
  description: string;
  code: string;
  tests: string;
}

function cleanCode(value: string): string {
  return value
    .replace(/^\s*```(?:tsx?|jsx?|typescript|javascript)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim()
    .slice(0, MAX_CODE_CHARS);
}

function normalizeTask(value: unknown): GeneratedTask | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;

  const title = typeof raw.title === 'string' ? raw.title.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
  const description = typeof raw.description === 'string' ? raw.description.trim().slice(0, 600) : '';
  const code = typeof raw.code === 'string' ? cleanCode(raw.code) : '';

  const tests = Array.isArray(raw.tests)
    ? raw.tests
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
    : typeof raw.tests === 'string'
      ? raw.tests
          .split('\n')
          .map((item) => item.trim())
          .filter(Boolean)
      : [];

  if (title.length < 3 || code.length === 0 || tests.length === 0) return null;

  return {
    title,
    description,
    code,
    tests: tests.join('\n').slice(0, MAX_TESTS_CHARS),
  };
}


export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const limit = checkRateLimit(`lessons:generate:${getClientKey(req)}`, {
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });
  if (!limit.ok) {
    return tooManyRequests(`Слишком много запросов: не чаще ${RATE_LIMIT} в минуту`, limit.retryAfterSec);
  }

  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Нужен вход в аккаунт' }, { status: 401 });

  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: 'Тело запроса должно быть JSON' }, { status: 400 });

  const classId = typeof body.classId === 'string' ? body.classId : '';
  if (!UUID.test(classId)) {
    return NextResponse.json({ error: 'Выберите класс, в котором вы преподаватель' }, { status: 400 });
  }

  const prompt = typeof body.prompt === 'string' ? body.prompt : '';
  const verdict = checkTeacherGenerationPrompt(prompt);
  if (!verdict.ok) {
    return NextResponse.json({ error: verdict.reason, code: verdict.code }, { status: 422 });
  }

  try {
    const role = await getClassRole(user.id, classId);
    if (role !== 'teacher') {
      return NextResponse.json(
        { error: 'Генерировать задания может только преподаватель этого класса.' },
        { status: 403 },
      );
    }
  } catch (error: unknown) {
    return databaseUnavailable(error);
  }

  const now = Date.now();
  const actor = { key: `user:${user.id}`, plan: user.plan };
  const budget = await safeReadBudget(actor.key, { plan: actor.plan, now });

  if (budget && isBudgetExhausted(budget)) {
    return NextResponse.json(
      { error: budgetExhaustedMessage(budget, now), budget },
      {
        status: 429,
        headers: { 'Retry-After': String(budgetResetSeconds(budget, now)) },
      },
    );
  }

  try {
    const response = await getDeepSeek().chat.completions.create({
      model: 'deepseek-flash',
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `Создай задание на тему: ${prompt.slice(0, MAX_PROMPT_CHARS)}` },
      ],
      temperature: 0.7,
      max_tokens: 1_800,
    });

    const content = response.choices[0]?.message.content ?? '';
    const clean = content.replace(/```json/gi, '').replace(/```/g, '').trim();

    // Списываем фактический расход сразу: даже если модель вернула битый JSON,
    // токены уже потрачены, и квота не должна обходить этот вызов.
    const usage = response.usage;
    const charged = usage
      ? await safeChargeBudget(
          actor.key,
          billableTokens({
            promptTokens: usage.prompt_tokens,
            completionTokens: usage.completion_tokens,
            cacheHitTokens:
              (usage as { prompt_cache_hit_tokens?: number }).prompt_cache_hit_tokens ?? 0,
            cacheMissTokens:
              (usage as { prompt_cache_miss_tokens?: number }).prompt_cache_miss_tokens ?? 0,
          }),
          { plan: actor.plan },
        )
      : null;

    let parsed: unknown;
    try {
      parsed = JSON.parse(clean);
    } catch {
      return NextResponse.json(
        { error: 'Модель вернула невалидный JSON: попробуйте ещё раз' },
        { status: 502 },
      );
    }

    const task = normalizeTask(parsed);
    if (!task) {
      return NextResponse.json(
        { error: 'Модель вернула задание без кода или тестов: попробуйте переформулировать' },
        { status: 502 },
      );
    }

    return NextResponse.json({ task, ...(charged ? { budget: charged } : {}) });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);

    if (/DEEPSEEK_API_KEY/.test(message)) {
      return NextResponse.json(
        { error: 'Генератор заданий не настроен: на сервере нет DEEPSEEK_API_KEY' },
        { status: 503 },
      );
    }

    console.error('[Lessons] Не удалось сгенерировать задание:', error);
    return NextResponse.json({ error: 'Модель недоступна: попробуйте позже' }, { status: 502 });
  }
}
