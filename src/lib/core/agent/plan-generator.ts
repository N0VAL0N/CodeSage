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
  return steps.slice(0, 8);
}

/**
 * Модель иногда оборачивает JSON в текст или markdown, даже когда её просят
 * этого не делать. Сначала пробуем честный JSON, затем — первый массив в ответе.
 */
function parseStepsContent(content: string): GeneratedStep[] {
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

  const systemPrompt = `Ты — архитектор программного обеспечения.
Твоя задача — разбить задачу пользователя на четкие, последовательные шаги.
Ты видишь скелет проекта. Не придумывай лишних шагов: максимум 8.
Верни СТРОГО валидный JSON-массив объектов без markdown-разметки (без \`\`\`json).
Формат каждого объекта:
{
  "seq": 1,
  "title": "Краткое название",
  "type": "read|debug|refactor",
  "instruction": "Что именно нужно сделать на этом шаге"
}`;

  const userPrompt = `ЗАДАЧА ПОЛЬЗОВАТЕЛЯ: ${userTask}

СОСТАВЬ ПЛАН ДЕЙСТВИЙ:`;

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
    steps: parseStepsContent(content),
    usage: toPlanUsage(response.usage),
  };
}
