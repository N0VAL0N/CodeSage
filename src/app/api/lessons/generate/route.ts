import { NextResponse } from 'next/server';
import OpenAI from 'openai';

import {
  checkTeacherGenerationPrompt,
  normalizeAssignmentPath,
  parseAssignmentFiles,
  parseHiddenTests,
  type AssignmentFile,
} from '@/lib/classes/assignment-logic';
import {
  DEFAULT_PRACTICE_TOPIC,
  DEFAULT_TASK_DIFFICULTY,
  DEFAULT_TASK_LANGUAGE,
  buildTaskGenerationPrompt,
  defaultEntryFile,
  isTaskDifficulty,
  isTaskLanguage,
  taskDifficulty,
  type GeneratedLesson,
  type TaskDifficulty,
  type TaskLanguage,
} from '@/lib/classes/task-generation';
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
  safeConsumeTaskQuota,
  taskQuotaExhaustedMessage,
  type TaskQuotaState,
} from '@/lib/server/task-quota';
import {
  budgetExhaustedMessage,
  safeChargeBudget,
  safeReadBudget,
} from '@/lib/server/token-budget';

/**
 * Генератор учебных задач: личная практика (`/tasks`) и помощник преподавателя.
 *
 * Роут платный, поэтому повторяет правила остальных LLM-роутов: same-origin,
 * сессия, rate limit и дневная квота токенов. Режим преподавателя дополнительно
 * проверяет `classId` по `class_members`; личная практика списывает одну
 * генерацию из дневного лимита Free (`3` по умолчанию, Pro — безлимит).
 */

const RATE_LIMIT = Number(process.env.LESSONS_RATE_LIMIT ?? 10);
const RATE_WINDOW_MS = 60_000;
const MAX_PROMPT_CHARS = 600;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SYSTEM_PROMPT = `Ты — методист CodeSage и генератор учебных заданий по JavaScript/TypeScript/React.
Ты создаёшь задачи для студентов, а не код для продакшена.

Правила:
- Соблюдай запрошенные сложность, стек и количество файлов.
- Не пиши полные приложения: небольшая программа с намеренной ошибкой или пропуском.
- Без внешних библиотек, кроме React; относительные импорты — только между выданными файлами.
- Код должен быть компилируемым и экспортировать функции, которые проверяют тесты.
- Входной файл (entryFile) обязан реэкспортировать всё, что вызывают тесты.
- Тесты — синхронные выражения с expect из Vitest-подобного API: toBe, toEqual, toContain, toHaveLength, toThrow.
- Не используй DOM, fetch, таймеры, асинхронность и импорты npm-пакетов в тестах.
- Верни СТРОГО JSON без markdown и без пояснений:
{
  "title": "Название до 80 символов",
  "description": "Что нужно сделать: 1-2 предложения",
  "entryFile": "src/task.ts",
  "files": [
    { "path": "src/task.ts", "content": "Стартовый код с ошибкой" }
  ],
  "tests": [
    { "name": "сложение", "code": "expect(add(1, 2)).toBe(3)" }
  ]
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

function cleanCode(value: string): string {
  return value
    .replace(/^\s*```(?:tsx?|jsx?|typescript|javascript)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
}

function rawFilesOf(raw: Record<string, unknown>, language: TaskLanguage): unknown[] {
  if (Array.isArray(raw.files)) return raw.files;

  // Совместимость со старым форматом `{ code }`: один файл по расширению стека.
  return typeof raw.code === 'string' ? [{ path: defaultEntryFile(language), content: raw.code }] : [];
}

function rawTestsOf(raw: Record<string, unknown>): unknown[] {
  if (Array.isArray(raw.tests)) return raw.tests;
  if (typeof raw.tests === 'string') return raw.tests.split('\n');
  return [];
}

/**
 * Приводим ответ модели к проверяемому виду.
 *
 * Модель может вернуть лишние файлы/тесты или старый формат `{ code, tests }`;
 * здесь всё проходит те же правила, что и задание класса: безопасные пути,
 * лимиты размеров, не больше запрошенного числа файлов и проверок.
 */
function normalizeTask(
  value: unknown,
  difficulty: TaskDifficulty,
  language: TaskLanguage,
): GeneratedLesson | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  const level = taskDifficulty(difficulty);

  const title = typeof raw.title === 'string' ? raw.title.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
  const description = typeof raw.description === 'string' ? raw.description.trim().slice(0, 600) : '';

  const cleanedFiles: AssignmentFile[] = [];
  for (const item of rawFilesOf(raw, language)) {
    if (typeof item !== 'object' || item === null) continue;
    const file = item as Record<string, unknown>;
    if (typeof file.path !== 'string' || typeof file.content !== 'string') continue;

    cleanedFiles.push({
      path: normalizeAssignmentPath(file.path),
      content: cleanCode(file.content),
    });
  }

  const filesVerdict = parseAssignmentFiles(cleanedFiles.slice(0, level.files));
  if (!filesVerdict.ok || filesVerdict.value.length === 0) return null;

  const files = filesVerdict.value;
  const requestedEntry =
    typeof raw.entryFile === 'string' ? normalizeAssignmentPath(raw.entryFile) : '';
  const entryFile = files.some((file) => file.path === requestedEntry)
    ? requestedEntry
    : files[0].path;

  const testsVerdict = parseHiddenTests(rawTestsOf(raw).slice(0, level.tests));
  if (!testsVerdict.ok || testsVerdict.value.length === 0) return null;

  const testCases = testsVerdict.value;
  const code = files.find((file) => file.path === entryFile)?.content ?? files[0].content;

  if (title.length < 3 || code.length === 0) return null;

  return {
    title,
    description,
    code,
    tests: testCases.map((test) => test.code).join('\n'),
    testCases,
    files,
    entryFile,
    difficulty,
    language,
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

  // Режим преподавателя включается только явным `classId`; без него это личная
  // практика на `/tasks`, где проверять роль не в чем, но лимит Free действует.
  const classId = typeof body.classId === 'string' ? body.classId.trim() : '';
  const classMode = classId.length > 0;

  if (classMode && !UUID.test(classId)) {
    return NextResponse.json({ error: 'Выберите класс, в котором вы преподаватель' }, { status: 400 });
  }

  const difficulty = body.difficulty === undefined ? DEFAULT_TASK_DIFFICULTY : body.difficulty;
  if (!isTaskDifficulty(difficulty)) {
    return NextResponse.json({ error: 'Неизвестная сложность задачи' }, { status: 400 });
  }

  const language = body.language === undefined ? DEFAULT_TASK_LANGUAGE : body.language;
  if (!isTaskLanguage(language)) {
    return NextResponse.json({ error: 'Этот язык или фреймворк пока не поддерживается' }, { status: 400 });
  }

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (classMode && prompt.length === 0) {
    return NextResponse.json({ error: 'Опишите, какое задание нужно.' }, { status: 422 });
  }

  const topic = prompt || DEFAULT_PRACTICE_TOPIC;
  const verdict = checkTeacherGenerationPrompt(topic);
  if (!verdict.ok) {
    return NextResponse.json({ error: verdict.reason, code: verdict.code }, { status: 422 });
  }

  if (classMode) {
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
  }

  // Без ключа модель не будет вызвана: не списываем ни токены, ни дневную задачу.
  if (!process.env.DEEPSEEK_API_KEY) {
    return NextResponse.json(
      { error: 'Генератор заданий не настроен: на сервере нет DEEPSEEK_API_KEY' },
      { status: 503 },
    );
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

  let taskQuota: TaskQuotaState | null = null;

  if (!classMode) {
    const reservation = await safeConsumeTaskQuota(user.id, { plan: user.plan, now });
    if (reservation) {
      taskQuota = reservation.state;
      if (!reservation.allowed) {
        return NextResponse.json(
          { error: taskQuotaExhaustedMessage(reservation.state, now), quota: reservation.state },
          {
            status: 429,
            headers: {
              'Retry-After': String(Math.max(1, Math.ceil((reservation.state.resetAt - now) / 1000))),
            },
          },
        );
      }
    }
  }

  try {
    const response = await getDeepSeek().chat.completions.create({
      model: 'deepseek-flash',
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: buildTaskGenerationPrompt(
            topic.slice(0, MAX_PROMPT_CHARS),
            difficulty,
            language,
          ),
        },
      ],
      temperature: 0.7,
      max_tokens: 2_400,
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
        {
          error: 'Модель вернула невалидный JSON: попробуйте ещё раз',
          ...(taskQuota ? { quota: taskQuota } : {}),
        },
        { status: 502 },
      );
    }

    const task = normalizeTask(parsed, difficulty, language);
    if (!task) {
      return NextResponse.json(
        {
          error: 'Модель вернула задание без кода или тестов: попробуйте переформулировать',
          ...(taskQuota ? { quota: taskQuota } : {}),
        },
        { status: 502 },
      );
    }

    return NextResponse.json({
      task,
      ...(taskQuota ? { quota: taskQuota } : {}),
      ...(charged ? { budget: charged } : {}),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);

    if (/DEEPSEEK_API_KEY/.test(message)) {
      return NextResponse.json(
        { error: 'Генератор заданий не настроен: на сервере нет DEEPSEEK_API_KEY' },
        { status: 503 },
      );
    }

    console.error('[Lessons] Не удалось сгенерировать задание:', error);
    return NextResponse.json(
      {
        error: 'Модель недоступна: попробуйте позже',
        ...(taskQuota ? { quota: taskQuota } : {}),
      },
      { status: 502 },
    );
  }
}
