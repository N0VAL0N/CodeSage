import { NextResponse } from 'next/server';
import OpenAI from 'openai';
import { ideTools } from '@/lib/ide/tools';
import type { DeepSeekUsage } from '@/lib/core/llm/client';
import type { AgentChatResponse } from '@/types/agent';
import { compressHistory, type ChatMessage } from '@/lib/core/agent/memory';
import {
  COMPACT_TRIGGER,
  MAX_HISTORY_MESSAGES,
  buildCompacted,
  sanitizeHistory,
  splitForCompaction,
  type AgentMessage,
} from '@/lib/core/agent/history';
import { checkRateLimit, getClientKey, isSameOrigin } from '@/lib/server/rate-limit';

type CompletionUsage = OpenAI.CompletionUsage;

/** Запросов в минуту с одного IP. Роут платный (DeepSeek), поэтому по умолчанию жёстко. */
const RATE_LIMIT = Number(process.env.AGENT_CHAT_RATE_LIMIT ?? 20);
const RATE_WINDOW_MS = 60_000;

let client: OpenAI | null = null;

/** Ленивая инициализация: без DEEPSEEK_API_KEY роут отвечает понятной ошибкой, а не падает на импорте. */
function getDeepSeek(): OpenAI {
  if (!client) {
    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) throw new Error('DEEPSEEK_API_KEY не настроен на сервере');
    client = new OpenAI({ baseURL: 'https://api.deepseek.com', apiKey });
  }
  return client;
}

/** Аргументы инструмента приходят строкой JSON от модели — падать на этом нельзя. */
function parseToolArgs(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw || '{}');
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // ignore: ниже вернём пустой объект, инструмент сам скажет, что аргументов нет
  }
  return {};
}

/** DeepSeek добавляет поля кэша поверх схемы OpenAI — приводим к контракту клиента. */
function toAgentUsage(usage: CompletionUsage | undefined): AgentChatResponse['usage'] {
  if (!usage) return undefined;
  const deepseek = usage as DeepSeekUsage;

  return {
    prompt_tokens: usage.prompt_tokens,
    completion_tokens: usage.completion_tokens,
    prompt_cache_hit_tokens: deepseek.prompt_cache_hit_tokens ?? 0,
    prompt_cache_miss_tokens: deepseek.prompt_cache_miss_tokens ?? 0,
  };
}

/**
 * Auto Compact: длинную историю заменяем одним фактом.
 * Ключ LLM живёт только на сервере, поэтому сжатие делает он, а клиент получает
 * готовую сводку и подставляет её в свою историю.
 */
async function compactIfNeeded(
  messages: AgentMessage[],
): Promise<{ messages: AgentMessage[]; compacted?: NonNullable<AgentChatResponse['compacted']> }> {
  if (messages.length <= COMPACT_TRIGGER) return { messages };

  const split = splitForCompaction(messages);
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!split || !apiKey) return { messages };

  try {
    const summary = await compressHistory(split.dropped as ChatMessage[], apiKey);
    return {
      messages: buildCompacted(split.head, summary, split.keep),
      compacted: { summary, droppedCount: split.dropped.length },
    };
  } catch (error: unknown) {
    console.warn('[Agent] Не удалось сжать историю:', error);
    return { messages };
  }
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: 'Источник запроса не совпадает с хостом' }, { status: 403 });
  }

  const limit = checkRateLimit(getClientKey(req), { limit: RATE_LIMIT, windowMs: RATE_WINDOW_MS });
  if (!limit.ok) {
    return NextResponse.json(
      { error: `Слишком много запросов: не чаще ${RATE_LIMIT} в минуту` },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } },
    );
  }

  try {
    const body = (await req.json()) as { history?: unknown };

    if (Array.isArray(body.history) && body.history.length > MAX_HISTORY_MESSAGES) {
      return NextResponse.json(
        { error: `История слишком длинная (${body.history.length} > ${MAX_HISTORY_MESSAGES})` },
        { status: 413 },
      );
    }

    const history = sanitizeHistory(body.history);
    if (!history) {
      return NextResponse.json({ error: 'history обязателен: массив сообщений диалога' }, { status: 400 });
    }

    const prepared = await compactIfNeeded(history);

    const response = await getDeepSeek().chat.completions.create({
      model: 'deepseek-flash',
      messages: prepared.messages as OpenAI.Chat.ChatCompletionMessageParam[],
      tools: ideTools,
      tool_choice: 'auto',
      temperature: 0.1,
      max_tokens: 2000,
    });


    const message = response.choices[0].message;

    // Если модель хочет вызвать инструменты
    if (message.tool_calls && message.tool_calls.length > 0) {
      const toolCalls: NonNullable<AgentChatResponse['toolCalls']> = [];

      for (const call of message.tool_calls) {
        if (call.type !== 'function') continue;
        toolCalls.push({
          id: call.id,
          name: call.function.name,
          args: parseToolArgs(call.function.arguments),
        });
      }

      if (toolCalls.length > 0) {
        return NextResponse.json({
          type: 'tool_calls',
          toolCalls,
          ...(prepared.compacted ? { compacted: prepared.compacted } : {}),
        } satisfies AgentChatResponse);
      }
    }

    // Если просто текст
    return NextResponse.json({
      type: 'text',
      content: message.content || '',
      ...(prepared.compacted ? { compacted: prepared.compacted } : {}),
      // DeepSeek добавляет поля кэша поверх схемы OpenAI
      usage: toAgentUsage(response.usage),
    } satisfies AgentChatResponse);
  } catch (error: unknown) {
    console.error('[Agent API Error]:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

