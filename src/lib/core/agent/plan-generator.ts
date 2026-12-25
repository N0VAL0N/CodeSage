import OpenAI from 'openai';
import type { ContextPayload, PlanStep } from '../types';

export interface GeneratedStep {
  seq: number;
  title: string;
  instruction: string;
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
 * Один этап — одна законченная итерация. Микро-шаги «создать файл», «коммит»,
 * «превью» раздувают план и стоимость, поэтому модель ограничена тремя
 * результатами; для обычной задачи достаточно одного.
 */
export const MAX_GENERATED_STEPS = 3;

export const PLAN_SYSTEM_PROMPT = `Ты — архитектор программного обеспечения.
Твоя задача — сформулировать план от результата, а не от действий.
Один этап = одна законченная итерация: результат, который пользователь увидит.
Не дроби задачу на файлы, коммиты, предпросмотр, чтение и мелкие правки.
Для одной задачи (например, «исправь баг») верни 1 этап; 2–${MAX_GENERATED_STEPS} этапа — только если есть независимые результаты.
Внутри instruction опиши внутренние детали одним абзацем: что проанализировать, что изменить и как проверить в конце. Коммит и проверка — в конце этапа, а не после каждого файла.
Не выдумывай факты, цифры, отзывы, логотипы и названия моделей.
Если результат визуальный (лендинг, страница, интерфейс), сделай его визуально богатым и современным: hero, акценты, градиенты/анимации по запросу, карточки, сетка, адаптивность, плавные переходы. Используй только реальные факты из запроса и проекта; если данных нет — честные тексты без фейков.
Ты видишь скелет проекта. Максимум ${MAX_GENERATED_STEPS} этапа.
Верни СТРОГО валидный JSON-массив объектов без markdown-разметки (без \`\`\`json).
Формат каждого объекта:
{
  "seq": 1,
  "title": "Краткое название результата",
  "type": "read|debug|refactor",
  "instruction": "Что должно получиться и какие внутренние шаги для этого сделать"
}`;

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

    steps.push({ seq: steps.length + 1, title, instruction, type });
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

Сформулируй план от результата. Один этап — одна законченная итерация; для обычной задачи достаточно одного этапа.`;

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
