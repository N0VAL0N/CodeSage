import OpenAI from 'openai';
import type { ContextPayload, PlanStep } from '../types';
import { buildContext } from '../context/builder';
import { getProfile, type ContourId } from '../profiles';
import { buildMentorInstruction } from '../profiles/instruction';
import { reasoningExceedsLimit } from '../agent/action-guard';
import {
  LOOP_STREAM_CHECK_INTERVAL,
  detectStreamLoop,
  loopRecoveryMessage,
  type LoopKind,
} from '../agent/loop-guard';
import { parseToolArguments } from '../agent/tool-args';

/**
 * Чат наставника идёт в контуре «учёба с преподавателем»: роль, формат ответа и
 * запрет на готовый код берутся из реестра контуров, а не из текста роута.
 */
const MENTOR_CONTOUR: ContourId = 'learn_with_teacher';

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
  const profile = getProfile(MENTOR_CONTOUR);

  // cachePrefix не трогаем, чтобы не сбить кэш; роль наставника — второй
  // system-месседж, стабильный внутри контура.
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: 'system', content: payload.cachePrefix },
    { role: 'system', content: buildMentorInstruction(profile) },
  ];

  // Динамическая часть: собираем на лету, добавляя текущий шаг.
  const dynamic = buildContext({
    skeleton: { modules: [], totalFiles: 0, totalFunctions: 0 },
    skeletonText: '',
    currentStep: step,
  });

  // Шаг мог уже попасть в payload сессии — второй раз его не дублируем.
  const background =
    step && payload.dynamicPart.includes(`[STEP ${step.seq}]`)
      ? payload.dynamicPart
      : [payload.dynamicPart, dynamic.dynamicPart].filter(Boolean).join('\n\n');

  if (background || tutorDynamic) {
    messages.push({
      role: 'user',
      content: [
        '=== ФОН (это не задача) ===',
        'Ниже шаг плана и состояние попытки. Это контекст для ответа, а не тема разговора:',
        'вопрос пользователя придёт следующим сообщением — отвечай на него.',
        background,
        tutorDynamic,
      ]
        .filter(Boolean)
        .join('\n\n'),
    });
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

export interface AgentStreamToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** Сырой JSON, если аргументы пришли неполными: нужен для диагностики и повтора. */
  rawArgs?: string;
  /** Аргументы не разобраны как полный JSON-объект — вызов нельзя исполнять. */
  argumentError?: string;
}

export interface AgentStreamResult {
  content: string;
  /** Промежуточные рассуждения модели (DeepSeek `reasoning_content`). */
  reasoningContent: string;
  toolCalls: AgentStreamToolCall[];
  usage?: DeepSeekUsage;
  /** Пользователь нажал «Стоп» или соединение оборвалось. */
  aborted: boolean;
  /** Рассуждение превысило лимит до tool_call — поток оборван сервером. */
  reasoningLimitHit?: boolean;
  /** Петля в thinking/visible-ответе: поток оборван, раннеру нужен recovery. */
  loopDetected?: LoopKind;
  loopMessage?: string;
}

export interface AgentStreamOptions {
  /** Отчёт после исчерпания раундов: инструменты модели не отдаются. */
  final?: boolean;
  signal?: AbortSignal;
  /**
   * В истории есть assistant-сообщения без reasoning_content: DeepSeek в
   * thinking-режиме может ответить 400. На этот раунд честно выключаем thinking.
   */
  thinkingDisabled?: boolean;
  /** Живой текст ответа: сервер отдаёт его SSE-событиями. */
  onText?: (text: string) => void;
  /** Живые рассуждения модели: отдельное SSE-событие, не итоговый ответ. */
  onReasoning?: (text: string) => void;
}

/**
 * Один раунд агента потоком. Текст уходит в `onText` по мере поступления,
 * tool calls собираются из дельт (имя приходит первым чанком, аргументы —
 * фрагментами) и отдаются вызывающему только после закрытия потока.
 */
export async function askAgentStream(
  messages: OpenAI.Chat.ChatCompletionMessageParam[],
  tools: OpenAI.Chat.ChatCompletionTool[],
  options: AgentStreamOptions = {},
): Promise<AgentStreamResult> {
  const deepseek = getClient();
  const partials = new Map<number, { id: string; name: string; args: string }>();
  let content = '';
  let reasoningContent = '';
  let usage: DeepSeekUsage | undefined;
  let aborted = false;
  let reasoningLimitHit = false;
  let loopDetected: LoopKind | undefined;
  let loopMessage: string | undefined;
  let nextLoopCheck = LOOP_STREAM_CHECK_INTERVAL;

  // Свой контроллер нужен, чтобы оборвать поток модели по лимиту рассуждения
  // или петле, сохранив внешний AbortSignal пользователя (кнопка «Стоп»).
  const controller = new AbortController();
  const forwardAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    const stream = await deepseek.chat.completions.create(
      {
        model: 'deepseek-flash',
        messages,
        tools,
        tool_choice: options.final ? 'none' : 'auto',
        temperature: 0.1,
        max_tokens: 2000,
        stream: true,
        stream_options: { include_usage: true },
        ...(options.thinkingDisabled ? { thinking: { type: 'disabled' as const } } : {}),
      } as OpenAI.Chat.ChatCompletionCreateParamsStreaming & {
        thinking?: { type: 'disabled' };
      },
      { signal: controller.signal },
    );

    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta as
        | {
            content?: string | null;
            reasoning_content?: string | null;
            tool_calls?: Array<{
              index?: number;
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          }
        | undefined;

      if (delta?.reasoning_content) {
        reasoningContent += delta.reasoning_content;
        options.onReasoning?.(delta.reasoning_content);

        // Пока модель не начала текст или tool_call, длинное рассуждение —
        // «философия»: обрываем поток и заставляем раннер требовать действие.
        if (
          !reasoningLimitHit &&
          partials.size === 0 &&
          content.length === 0 &&
          reasoningExceedsLimit(reasoningContent)
        ) {
          reasoningLimitHit = true;
          controller.abort();
          break;
        }
      }

      if (delta?.content) {
        content += delta.content;
        options.onText?.(delta.content);
      }

      for (const call of delta?.tool_calls ?? []) {
        const index = call.index ?? 0;
        const current = partials.get(index) ?? { id: '', name: '', args: '' };
        if (call.id) current.id = call.id;
        if (call.function?.name) current.name = call.function.name;
        if (call.function?.arguments) current.args += call.function.arguments;
        partials.set(index, current);
      }

      // Петли проверяем не на каждом символе, а раз в 50 новых: дешево и
      // успевает оборвать поток до того, как модель потратит весь лимит.
      if (
        !loopDetected &&
        partials.size === 0 &&
        reasoningContent.length + content.length >= nextLoopCheck
      ) {
        nextLoopCheck =
          reasoningContent.length + content.length + LOOP_STREAM_CHECK_INTERVAL;
        const detected = detectStreamLoop(reasoningContent, content);
        if (detected) {
          loopDetected = detected;
          loopMessage = loopRecoveryMessage(detected);
          controller.abort();
          break;
        }
      }

      if (chunk.usage) usage = chunk.usage as DeepSeekUsage;
    }
  } catch (error: unknown) {
    // Отмена — штатный путь: уже полученный текст сохраняем, новый запрос не шлём.
    if (options.signal?.aborted) {
      aborted = true;
    } else if (!reasoningLimitHit && !loopDetected) {
      throw error;
    }
  } finally {
    options.signal?.removeEventListener('abort', forwardAbort);
  }

  const toolCalls = [...partials.entries()]
    .sort(([left], [right]) => left - right)
    .flatMap(([, call], index): AgentStreamToolCall[] => {
      if (!call.name) return [];
      const parsed = parseToolArguments(call.args);
      return [
        {
          id: call.id || `stream-call-${index}`,
          name: call.name,
          args: parsed.args,
          ...(parsed.ok ? {} : { rawArgs: parsed.raw, argumentError: parsed.error }),
        },
      ];
    });

  return {
    content,
    reasoningContent,
    toolCalls,
    usage,
    aborted,
    ...(reasoningLimitHit ? { reasoningLimitHit: true } : {}),
    ...(loopDetected ? { loopDetected } : {}),
    ...(loopMessage ? { loopMessage } : {}),
  };
}