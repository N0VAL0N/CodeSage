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
import {
  ToolCallAccumulator,
  type AgentStreamToolCall,
  type ToolCallDelta,
} from '../agent/tool-call-stream';

export type { AgentStreamToolCall } from '../agent/tool-call-stream';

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
  /** Поток закрылся с finish_reason: length — ответ оборван лимитом вывода. */
  truncated?: boolean;
  /** Финальная причина остановки потока провайдером. */
  finishReason?: string | null;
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
 * Лимит вывода одного раунда агента. Раньше было 2 000 токенов: большой файл
 * (например, CSS на 10K токенов) физически не влезал, JSON обрывался. Теперь по
 * умолчанию 8 000 (как non-thinking режим DeepSeek), а дробить файлы всё равно
 * обязаны create_file/append_file. Значение можно переопределить env.
 */
export const DEFAULT_AGENT_MAX_TOKENS = 8_000;

export function agentMaxTokens(): number {
  const raw = Number(process.env.AGENT_MAX_TOKENS);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_AGENT_MAX_TOKENS;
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
  const accumulator = new ToolCallAccumulator();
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
        max_tokens: agentMaxTokens(),
        stream: true,
        stream_options: { include_usage: true },
        ...(options.thinkingDisabled ? { thinking: { type: 'disabled' as const } } : {}),
      } as OpenAI.Chat.ChatCompletionCreateParamsStreaming & {
        thinking?: { type: 'disabled' };
      },
      { signal: controller.signal },
    );

    for await (const chunk of stream) {
      const choice = chunk.choices[0];
      const delta = choice?.delta as
        | {
            content?: string | null;
            reasoning_content?: string | null;
            tool_calls?: ToolCallDelta[];
          }
        | undefined;

      if (delta?.reasoning_content) {
        reasoningContent += delta.reasoning_content;
        options.onReasoning?.(delta.reasoning_content);

        // Пока модель не начала текст или tool_call, длинное рассуждение —
        // «философия»: обрываем поток и заставляем раннер требовать действие.
        if (
          !reasoningLimitHit &&
          !accumulator.hasPartials &&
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
        accumulator.pushDelta(call);
      }

      // finish_reason — финальный сигнал провайдера. До него tool_calls не
      // валидируются: аргументы ещё могут прийти следующими дельтами.
      if (choice?.finish_reason) accumulator.setFinishReason(choice.finish_reason);

      // Петли проверяем не на каждом символе, а раз в 50 новых: дешево и
      // успевает оборвать поток до того, как модель потратит весь лимит.
      if (
        !loopDetected &&
        !accumulator.hasPartials &&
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

  const finalized = accumulator.finalize({
    interrupted: aborted || reasoningLimitHit || Boolean(loopDetected),
  });

  return {
    content,
    reasoningContent,
    toolCalls: finalized.toolCalls,
    usage,
    aborted,
    ...(reasoningLimitHit ? { reasoningLimitHit: true } : {}),
    ...(loopDetected ? { loopDetected } : {}),
    ...(loopMessage ? { loopMessage } : {}),
    ...(finalized.truncated ? { truncated: true } : {}),
    finishReason: finalized.finishReason,
  };
}