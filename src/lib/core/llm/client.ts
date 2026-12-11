import OpenAI from 'openai';
import type { ContextPayload, PlanStep } from '../types';
import { buildContext } from '../context/builder';

export interface LLMResponse {
  content: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    cacheHitTokens: number;
    cacheMissTokens: number;
  };
}

/** Поля usage, которые DeepSeek добавляет поверх OpenAI-схемы. */
export interface DeepSeekUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
}

function getClient() {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error('❌ DEEPSEEK_API_KEY не найден.');
  return new OpenAI({ baseURL: 'https://api.deepseek.com', apiKey });
}

/** Динамическая часть от учебного контура: уровень подсказки, код студента, ошибка. */
export interface MentorOptions {
  tutorDynamic?: string;
}

function buildMessages(
  payload: ContextPayload,
  step: PlanStep | null,
  userMessage: string,
  tutorDynamic?: string,
) {
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: 'system', content: payload.cachePrefix },
  ];

  // Динамическая часть: собираем на лету, добавляя текущий шаг.
  // cachePrefix не трогаем, чтобы не сбить кэш.
  const dynamic = buildContext({
    skeleton: { modules: [], totalFiles: 0, totalFunctions: 0 },
    skeletonText: '',
    currentStep: step,
  });

  const combinedDynamic = [payload.dynamicPart, dynamic.dynamicPart, tutorDynamic]
    .filter(Boolean)
    .join('\n\n');

  if (combinedDynamic) {
    messages.push({ role: 'user', content: combinedDynamic });
  }

  messages.push({ role: 'user', content: userMessage });
  return messages;
}

export async function askMentor(
  payload: ContextPayload,
  step: PlanStep | null,
  userMessage: string,
  options: MentorOptions = {},
): Promise<LLMResponse> {
  const deepseek = getClient();
  const response = await deepseek.chat.completions.create({
    model: 'deepseek-flash',
    messages: buildMessages(payload, step, userMessage, options.tutorDynamic),
    temperature: 0.3,
    max_tokens: 800,
  });

  const choice = response.choices[0];
  const usage = response.usage as DeepSeekUsage | undefined;

  return {
    content: choice.message.content || '',
    usage: {
      promptTokens: usage?.prompt_tokens || 0,
      completionTokens: usage?.completion_tokens || 0,
      cacheHitTokens: usage?.prompt_cache_hit_tokens || 0,
      cacheMissTokens: usage?.prompt_cache_miss_tokens || 0,
    },
  };
}

export async function askMentorStream(
  payload: ContextPayload,
  step: PlanStep | null,
  userMessage: string,
  options: MentorOptions = {},
) {
  const deepseek = getClient();
  const stream = await deepseek.chat.completions.create({
    model: 'deepseek-flash',
    messages: buildMessages(payload, step, userMessage, options.tutorDynamic),
    temperature: 0.3,
    max_tokens: 1500,
    stream: true,
    stream_options: { include_usage: true },
  });
  return stream;
}