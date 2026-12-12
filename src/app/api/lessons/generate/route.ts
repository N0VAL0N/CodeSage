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
  extractJsonObject,
  isTaskDifficulty,
  isTaskLanguage,
  taskDifficulty,
  type GeneratedLesson,
  type TaskDifficulty,
  type TaskLanguage,
} from '@/lib/classes/task-generation';
import { databaseUnavailable, readJson, tooManyRequests } from '@/lib/server/api-errors';
import { getSessionUser } from '@/lib/server/auth';
import { getClassRole } from '@/lib/server/classes';
import { checkRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';
import {
  safeConsumeTaskQuota,
  safeRefundTaskQuota,
  taskQuotaExhaustedMessage,
  type TaskQuotaState,
} from '@/lib/server/task-quota';

/**
 * Генератор учебных задач: личная практика (`/tasks`) и помощник преподавателя.
 *
 * Стоимость ограничивает количество генераций, а не токены: Free списывает
 * одну задачу из дневного лимита (`3` по умолчанию, Pro — безлимит), плюс
 * общий rate limit от спама. Токенную квоту агента и наставника этот роут не
 * расходует. Режим преподавателя дополнительно проверяет `classId` по
 * `class_members`.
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

/**
 * `deepseek-flash` включает thinking по умолчанию: reasoning может занять весь
 * лимит ответа, оставив `content` пустым. Для JSON-генерации рассуждения не
 * нужны, поэтому отключаем их явно. В OpenAI SDK такого поля нет — провайдер
 * принимает его на верхнем уровне тела запроса.
 *
 * `max_tokens` не задаём: в non-thinking режиме провайдер по умолчанию даёт 8K,
 * и задача любого уровня помещается с запасом. Явный лимит только обрезал ответ.
 */
type TaskGenerationRequest = OpenAI.Chat.ChatCompletionCreateParamsNonStreaming & {
  thinking: { type: 'enabled' | 'disabled' };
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

  const userId = user.id;
  const userPlan = user.plan;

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
      const role = await getClassRole(userId, classId);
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

  // Без ключа модель не будет вызвана: дневная задача не тратится.
  if (!process.env.DEEPSEEK_API_KEY) {
    return NextResponse.json(
      { error: 'Генератор заданий не настроен: на сервере нет DEEPSEEK_API_KEY' },
      { status: 503 },
    );
  }

  const now = Date.now();
  let taskQuota: TaskQuotaState | null = null;
  let taskQuotaReserved = false;

  if (!classMode) {
    const reservation = await safeConsumeTaskQuota(userId, { plan: userPlan, now });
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
      taskQuotaReserved = !reservation.state.unlimited;
    }
  }

  /**
   * Ошибка до выдачи задачи: снимаем резерв, чтобы неудачная попытка не съедала
   * дневной лимит. Токены не возвращаем — провайдер уже потратил их на запрос.
   */
  async function failureResponse(
    error: string,
    status: number,
    retry: string,
  ): Promise<NextResponse> {
    let refunded = false;

    if (taskQuotaReserved) {
      taskQuotaReserved = false;
      const state = await safeRefundTaskQuota(userId, { plan: userPlan, now });
      if (state) {
        taskQuota = state;
        refunded = true;
      }
    }

    return NextResponse.json(
      {
        error: refunded ? `${error} Генерация не списана. ${retry}` : `${error} ${retry}`,
        ...(taskQuota ? { quota: taskQuota } : {}),
      },
      { status },
    );
  }

  try {
    const request: TaskGenerationRequest = {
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
      temperature: 0.3,
      response_format: { type: 'json_object' },
      thinking: { type: 'disabled' },
    };

    const response = await getDeepSeek().chat.completions.create(request);

    const content = response.choices[0]?.message.content ?? '';
    const finishReason = response.choices[0]?.finish_reason;

    if (content.trim().length === 0) {
      return failureResponse('Модель вернула пустой ответ.', 502, 'Попробуйте ещё раз.');
    }

    if (finishReason === 'length') {
      console.warn('[Lessons] Ответ модели обрезан по max_tokens', { chars: content.length });
      return failureResponse('Модель не уложилась в лимит ответа.', 502, 'Попробуйте ещё раз.');
    }

    const json = extractJsonObject(content);
    if (!json) {
      console.warn('[Lessons] В ответе модели нет JSON-объекта', {
        finishReason,
        chars: content.length,
      });
      return failureResponse('Модель вернула невалидный JSON.', 502, 'Попробуйте ещё раз.');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      console.warn('[Lessons] Невалидный JSON от модели', {
        finishReason,
        chars: json.length,
      });
      return failureResponse('Модель вернула невалидный JSON.', 502, 'Попробуйте ещё раз.');
    }

    const task = normalizeTask(parsed, difficulty, language);
    if (!task) {
      return failureResponse(
        'Модель вернула задание без кода или тестов.',
        502,
        'Попробуйте переформулировать.',
      );
    }

    return NextResponse.json({
      task,
      ...(taskQuota ? { quota: taskQuota } : {}),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);

    if (/DEEPSEEK_API_KEY/.test(message)) {
      return failureResponse(
        'Генератор заданий не настроен: на сервере нет DEEPSEEK_API_KEY.',
        503,
        'Сообщите администратору.',
      );
    }

    console.error('[Lessons] Не удалось сгенерировать задание:', error);
    return failureResponse('Модель недоступна.', 502, 'Попробуйте позже.');
  }
}
