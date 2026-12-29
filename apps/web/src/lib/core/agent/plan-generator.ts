import OpenAI from 'openai';
import type { ContextPayload, PlanStep } from '../types';

export interface GeneratedStep {
  seq: number;
  title: string;
  instruction: string;
  /** Микро-план этапа: 2–5 конкретных действий по порядку. */
  substeps: string[];
  type: PlanStep['type'];
}

/** Токены планировщика в терминах квоты: промахи кэша + ответ. */
export interface PlanGenerationUsage {
  promptTokens: number;
  completionTokens: number;
  cacheHitTokens: number;
  cacheMissTokens: number;
}

export interface GeneratedPlan {
  steps: GeneratedStep[];
  usage: PlanGenerationUsage;
}

const STEP_TYPES: ReadonlyArray<PlanStep['type']> = ['read', 'debug', 'refactor'];

/**
 * Общий план — не больше трёх этапов, но внутри этапа есть микро-план из
 * конкретных действий (`substeps`). Так исполнитель не «планирует внутри
 * планирования»: он читает файлы для общего плана и идёт по микро-шагам
 * инструментами. Для обычной задачи достаточно одного этапа.
 */
export const MAX_GENERATED_STEPS = 3;
export const MAX_SUBSTEPS = 5;

export const PLAN_SYSTEM_PROMPT = `Ты — архитектор программного обеспечения.
Твоя задача — сформулировать общий план от результата и разбить каждый этап на микро-части.
Общий план — 1–${MAX_GENERATED_STEPS} этапа: один этап = один результат, который увидит пользователь. Для обычной задачи («исправь», «сделай») достаточно 1 этапа; несколько — только если результаты независимы.
Внутри каждого этапа дай substeps — микро-план из 2–${MAX_SUBSTEPS} конкретных действий по порядку: что прочитать (read_file), что создать/изменить/удалить (create_file, патч, delete_file), что проверить (start_preview, git_commit). Один микро-шаг — одно действие, без философии.
Первый микро-шаг — прочитать нужные файлы для общего плана; не пиши «прочитать», если файл уже в контексте. Исполнитель работает по микро-плану: не пересказывает план текстом, а сразу вызывает инструменты. План → действие в том же ответе.
Если задача — выложить или опубликовать проект (Telegram-бот, мини-приложение, сайт, «задеплой», «создай репозиторий»), первым этапом ставь публикацию: substeps «github_create_repo», «github_push», «github_enable_pages» (для бота и мини-приложения — без branch), «github_check_build». Репозиторий и GitHub Pages нужны до первой сборки: без них ссылка на страницу отдаёт 404, а создать их можно и до готового кода.
В instruction опиши результат этапа одним абзацем; коммит и проверка — в конце этапа, а не после каждого файла.
Не выдумывай факты, метрики (uptime, млн пользователей), отзывы, логотипы и названия моделей (GPT-5 и т.п.). Цены тарифов — контент продукта, разрешены.
Если результат визуальный (лендинг, страница, интерфейс), сделай его визуально богатым и современным: hero, градиентный акцент, карточки, сетка, адаптивность, плавные анимации. В микро-план включи отдельный шаг на дизайн-токены и стили (styles.css), шаг на секции и шаг на проверку адаптивности и предпросмотра. Используй только реальные факты из запроса и проекта; если данных нет — честные тексты без фейков. Если результат НЕ визуальный (бот, API, сервер, скрипт, CLI, библиотека, публикация) — не добавляй шаги про дизайн-токены, hero и адаптивность: планируй файлы логики, конфиги, воркфлоу и их запуск (github_set_secret, github_check_build).
Ты видишь скелет проекта. Максимум ${MAX_GENERATED_STEPS} этапа, в каждом до ${MAX_SUBSTEPS} микро-шагов.
Верни СТРОГО валидный JSON-массив объектов без markdown-разметки (без \`\`\`json).
Формат каждого объекта:
{
  "seq": 1,
  "title": "Краткое название результата",
  "type": "read|debug|refactor",
  "instruction": "Что должно получиться на этапе",
  "substeps": ["Прочитай src/App.tsx", "Замени обработчик", "Проверь start_preview"]
}`;

function normalizeSubsteps(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];

  return raw
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .slice(0, MAX_SUBSTEPS);
}

/** Приводим ответ модели к валидным шагам: seq по порядку, тип из перечисления. */
function normalizeSteps(raw: unknown): GeneratedStep[] {
  if (!Array.isArray(raw)) throw new Error('Модель вернула не массив шагов');

  const steps: GeneratedStep[] = [];

  raw.forEach((item) => {
    if (typeof item !== 'object' || item === null) return;
    const candidate = item as Record<string, unknown>;

    const title = typeof candidate.title === 'string' ? candidate.title.trim() : '';
    const instruction = typeof candidate.instruction === 'string' ? candidate.instruction.trim() : '';
    if (!title || !instruction) return;

    const type = STEP_TYPES.includes(candidate.type as PlanStep['type'])
      ? (candidate.type as PlanStep['type'])
      : 'read';

    steps.push({
      seq: steps.length + 1,
      title,
      instruction,
      substeps: normalizeSubsteps(candidate.substeps),
      type,
    });
  });

  if (steps.length === 0) throw new Error('Модель вернула шаги без title/instruction');
  return steps.slice(0, MAX_GENERATED_STEPS);
}

/**
 * Модель иногда оборачивает JSON в текст или markdown, даже когда её просят
 * этого не делать. Сначала пробуем честный JSON, затем — первый массив в ответе.
 */
export function parsePlanStepsContent(content: string): GeneratedStep[] {
  const clean = content.replace(/```json/gi, '').replace(/```/g, '').trim();
  if (!clean) throw new Error('Планировщик вернул пустой ответ');

  try {
    const parsed: unknown = JSON.parse(clean);
    const steps = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { steps?: unknown }).steps)
        ? (parsed as { steps: unknown[] }).steps
        : parsed;
    return normalizeSteps(steps);
  } catch {
    const start = clean.indexOf('[');
    const end = clean.lastIndexOf(']');
    if (start < 0 || end <= start) throw new Error('В ответе планировщика нет JSON-массива шагов');

    return normalizeSteps(JSON.parse(clean.slice(start, end + 1)) as unknown);
  }
}

function toPlanUsage(usage: OpenAI.CompletionUsage | undefined): PlanGenerationUsage {
  if (!usage) {
    return { promptTokens: 0, completionTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0 };
  }

  const deepseek = usage as OpenAI.CompletionUsage & {
    prompt_cache_hit_tokens?: number;
    prompt_cache_miss_tokens?: number;
  };

  return {
    promptTokens: usage.prompt_tokens,
    completionTokens: usage.completion_tokens,
    cacheHitTokens: deepseek.prompt_cache_hit_tokens ?? 0,
    cacheMissTokens: deepseek.prompt_cache_miss_tokens ?? 0,
  };
}

/**
 * Один вызов модели на задачу. План генерируется ровно один раз и живёт в KV
 * (`/api/agent/plan`), поэтому повторный запуск не тратит токены на пересказ
 * того же маршрута.
 */
export async function generateSmartPlan(
  payload: ContextPayload,
  userTask: string,
): Promise<GeneratedPlan> {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error('DEEPSEEK_API_KEY не настроен на сервере');

  const deepseek = new OpenAI({ baseURL: 'https://api.deepseek.com', apiKey });

  const systemPrompt = PLAN_SYSTEM_PROMPT;

  const userPrompt = `ЗАДАЧА ПОЛЬЗОВАТЕЛЯ: ${userTask}

Сформулируй общий план (1–${MAX_GENERATED_STEPS} этапа) и для каждого этапа — микро-план substeps (2–${MAX_SUBSTEPS} конкретных действий). Для обычной задачи достаточно одного этапа. Первый микро-шаг — чтение нужных файлов; исполнитель не пересказывает план, а сразу действует.`;

  // thinking у deepseek-flash включён по умолчанию и может занять весь лимит
  // ответа, оставив content пустым. Для JSON-плана мышление только мешает.
  const request = {
    model: 'deepseek-flash',
    messages: [
      { role: 'system' as const, content: `${payload.cachePrefix}\n\n${systemPrompt}` },
      { role: 'user' as const, content: userPrompt },
    ],
    temperature: 0.2,
    thinking: { type: 'disabled' as const },
  };

  const response = await deepseek.chat.completions.create(
    request as OpenAI.ChatCompletionCreateParamsNonStreaming & {
      thinking: { type: 'disabled' };
    },
  );

  const content = response.choices[0]?.message.content ?? '';

  return {
    steps: parsePlanStepsContent(content),
    usage: toPlanUsage(response.usage),
  };
}
