import OpenAI from 'openai';
import type { ContextPayload, PlanStep } from '../types';

export interface GeneratedStep {
  seq: number;
  title: string;
  instruction: string;
  type: PlanStep['type'];
}

const STEP_TYPES: ReadonlyArray<PlanStep['type']> = ['read', 'debug', 'refactor'];

/** Приводим ответ модели к валидным шагам: seq по порядку, тип из перечисления. */
function normalizeSteps(raw: unknown): GeneratedStep[] {
  if (!Array.isArray(raw)) throw new Error('Модель вернула не массив шагов');

  const steps: GeneratedStep[] = [];

  raw.forEach((item, index) => {
    if (typeof item !== 'object' || item === null) return;
    const candidate = item as Record<string, unknown>;

    const title = typeof candidate.title === 'string' ? candidate.title.trim() : '';
    const instruction = typeof candidate.instruction === 'string' ? candidate.instruction.trim() : '';
    if (!title || !instruction) return;

    const type = STEP_TYPES.includes(candidate.type as PlanStep['type'])
      ? (candidate.type as PlanStep['type'])
      : 'read';

    steps.push({ seq: index + 1, title, instruction, type });
  });

  if (steps.length === 0) throw new Error('Модель вернула шаги без title/instruction');
  return steps;
}

export async function generateSmartPlan(
  payload: ContextPayload,
  userTask: string
): Promise<GeneratedStep[]> {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error('❌ DEEPSEEK_API_KEY не найден');

  const deepseek = new OpenAI({ baseURL: 'https://api.deepseek.com', apiKey });

  // Системный промпт для планировщика
  const systemPrompt = `Ты — архитектор программного обеспечения.
Твоя задача — разбить задачу пользователя на четкие, последовательные шаги.
Ты видишь скелет проекта. Не придумывай лишних шагов.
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

  try {
    const response = await deepseek.chat.completions.create({
      model: 'deepseek-flash',
      messages: [
        { role: 'system', content: payload.cachePrefix + '\n\n' + systemPrompt }, // Используем кэш!
        { role: 'user', content: userPrompt }
      ],
      temperature: 0.2, // Минимум креатива, максимум точности
    });

    const content = response.choices[0].message.content || '[]';
    
    // Очищаем от возможных markdown-тегов, если модель затупила
    const cleanJson = content.replace(/```json/g, '').replace(/```/g, '').trim();
    
    return normalizeSteps(JSON.parse(cleanJson));
  } catch (error: unknown) {
    console.error('[Plan Generator Error]:', error);
    // В случае ошибки возвращаем базовый план-заглушку
    return [
      { seq: 1, title: 'Анализ задачи', instruction: userTask, type: 'read' }
    ];
  }
}
