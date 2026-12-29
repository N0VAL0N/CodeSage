import { drainSse } from '../../client/sse';
import type { AgentChatResponse } from '../../../types/agent';
import type { BudgetState } from './budget';
import type { AgentMessage } from './history';
import type { LoopKind } from './loop-guard';
import type { ProjectRuleFile } from './project-rules';
import type { ContourId } from '../profiles';

/**
 * Один раунд агента. `stream: true` включает SSE: текст уходит в `onText`
 * по мере генерации, а tool calls, usage и бюджет приходят событиями в конце.
 *
 * JSON-ответ остаётся запасным путём: старые тесты и сервер без стрима
 * продолжают работать без изменений.
 */

export interface AgentStreamResponse extends AgentChatResponse {
  /** Текст пришёл SSE-событиями — в `onText` его уже отдали. */
  streamed?: boolean;
  /** Поток оборван пользователем. */
  stopped?: boolean;
  /**
   * Соединение закрылось без финального события `done`: часть ответа и вызовов
   * могла не дойти до клиента. Такой раунд нельзя считать завершённым шагом.
   */
  interrupted?: boolean;
}

const LOOP_KINDS: ReadonlySet<string> = new Set<LoopKind>([
  'thinking_loop',
  'semantic_loop',
  'output_loop',
  'stagnation',
  'tool_call_loop',
  'file_read_ceiling',
  're_derived_reasoning',
]);

function parseLoopKind(value: unknown): LoopKind | undefined {
  return typeof value === 'string' && LOOP_KINDS.has(value) ? (value as LoopKind) : undefined;
}

export interface AgentRequestOptions {
  sessionId?: string;
  contour?: ContourId;
  final?: boolean;
  planHash?: string;
  assignmentId?: string;
  /** Автономный режим: сервер дописывает правила профиля и не спрашивает клиента. */
  autonomous?: boolean;
  /** Правила проекта (AGENTS.md/HARDCODE.md/.codesage/rules.md) — динамическая часть контекста. */
  projectRules?: ProjectRuleFile[];
  signal?: AbortSignal;
  onText?: (text: string) => void;
  onReasoning?: (text: string) => void;
}

function toAgentUsage(
  payload: Partial<AgentChatResponse['usage']> | undefined,
): AgentChatResponse['usage'] {
  return {
    prompt_tokens: Number(payload?.prompt_tokens) || 0,
    completion_tokens: Number(payload?.completion_tokens) || 0,
    prompt_cache_hit_tokens: Number(payload?.prompt_cache_hit_tokens) || 0,
    prompt_cache_miss_tokens: Number(payload?.prompt_cache_miss_tokens) || 0,
  };
}

function parseJson<T>(data: string): T | null {
  try {
    return JSON.parse(data) as T;
  } catch {
    return null;
  }
}

async function readStream(
  response: Response,
  onText?: (text: string) => void,
  onReasoning?: (text: string) => void,
): Promise<AgentStreamResponse> {
  if (!response.body) throw new Error('Сервер не отдал поток — проверь /api/agent/chat');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let reasoning = '';
  let toolCalls: NonNullable<AgentChatResponse['toolCalls']> = [];
  let usage: AgentChatResponse['usage'] | undefined;
  let budget: BudgetState | undefined;
  let compacted: AgentChatResponse['compacted'];
  let reasoningLimitHit = false;
  let loopDetected: LoopKind | undefined;
  let loopMessage: string | undefined;
  let truncated = false;
  let stopped = false;
  /** Финальное событие `done`: без него поток оборвался на полуслове. */
  let doneSeen = false;

  const handle = (event: string, data: string) => {
    if (event === 'reasoning') {
      const payload = parseJson<{ text?: string }>(data);
      if (!payload?.text) return;
      reasoning += payload.text;
      onReasoning?.(payload.text);
      return;
    }

    if (event === 'message') {
      const payload = parseJson<{ text?: string }>(data);
      if (!payload?.text) return;
      text += payload.text;
      onText?.(payload.text);
      return;
    }

    if (event === 'tool_calls') {
      const payload = parseJson<{ toolCalls?: NonNullable<AgentChatResponse['toolCalls']> }>(data);
      toolCalls = Array.isArray(payload?.toolCalls) ? payload.toolCalls : [];
      return;
    }

    if (event === 'usage') {
      const payload = parseJson<Partial<AgentChatResponse['usage']>>(data);
      if (payload) usage = toAgentUsage(payload);
      return;
    }

    if (event === 'budget') {
      const payload = parseJson<BudgetState>(data);
      if (payload) budget = payload;
      return;
    }

    if (event === 'compacted') {
      const payload = parseJson<AgentChatResponse['compacted']>(data);
      if (payload) compacted = payload;
      return;
    }

    if (event === 'reasoning_limit') {
      reasoningLimitHit = true;
      return;
    }

    if (event === 'truncated') {
      truncated = true;
      return;
    }

    if (event === 'loop_detected' || event === 'stagnation') {
      const payload = parseJson<{ kind?: unknown; message?: string }>(data);
      const kind = parseLoopKind(payload?.kind);
      if (kind) loopDetected = kind;
      if (typeof payload?.message === 'string' && payload.message.length > 0) {
        loopMessage = payload.message;
      }
      return;
    }

    if (event === 'done') {
      doneSeen = true;
      const payload = parseJson<{
        aborted?: boolean;
        reasoningLimitHit?: boolean;
        loopDetected?: unknown;
        loopMessage?: string;
        truncated?: boolean;
        budget?: BudgetState;
      }>(data);
      stopped = payload?.aborted === true;
      if (payload?.reasoningLimitHit === true) reasoningLimitHit = true;
      if (payload?.truncated === true) truncated = true;
      const kind = parseLoopKind(payload?.loopDetected);
      if (kind) loopDetected = kind;
      if (typeof payload?.loopMessage === 'string' && payload.loopMessage.length > 0) {
        loopMessage = payload.loopMessage;
      }
      if (payload?.budget) budget = payload.budget;
      return;
    }

    if (event === 'error') {
      const payload = parseJson<{ message?: string }>(data);
      throw new Error(payload?.message ?? 'Ошибка потока агента');
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const { events, rest } = drainSse(buffer);
      buffer = rest;
      for (const event of events) handle(event.event, event.data);
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      const tail = drainSse(`${buffer}\n\n`);
      for (const event of tail.events) handle(event.event, event.data);
    }
  } catch (error: unknown) {
    const aborted =
      (error instanceof DOMException && error.name === 'AbortError') ||
      (error instanceof Error && /abort/i.test(error.name));
    if (!aborted) throw error;
    stopped = true;
  }

  return {
    type: toolCalls.length > 0 ? 'tool_calls' : 'text',
    content: text,
    ...(reasoning ? { reasoning } : {}),
    ...(reasoningLimitHit ? { reasoningLimitHit: true } : {}),
    ...(loopDetected ? { loopDetected } : {}),
    ...(loopMessage ? { loopMessage } : {}),
    ...(truncated ? { truncated: true } : {}),
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
    ...(usage ? { usage } : {}),
    ...(budget ? { budget } : {}),
    ...(compacted ? { compacted } : {}),
    ...(!doneSeen && !stopped ? { interrupted: true } : {}),
    streamed: true,
    stopped,
  };
}

export async function requestAgent(
  history: AgentMessage[],
  options: AgentRequestOptions,
): Promise<AgentStreamResponse> {
  let response: Response;

  try {
    response = await fetch('/api/agent/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        history,
        // Без флага сервер отвечает JSON целиком — стрим нужен для живого текста.
        stream: true,
        ...(options.sessionId ? { sessionId: options.sessionId } : {}),
        // Сервер выбирает по контуру промпт и список инструментов: клиент не решает это сам.
        ...(options.contour ? { contour: options.contour } : {}),
        // Отчёт после исчерпания раундов: сервер запрещает вызовы инструментов.
        ...(options.final ? { final: true } : {}),
        // Хеш плана — метаданные: в промпт не попадает и кэш не инвалидирует.
        ...(options.planHash ? { planHash: options.planHash } : {}),
        // Режим задания: сервер сам проверит членство и соберёт политику из БД.
        ...(options.assignmentId ? { assignmentId: options.assignmentId } : {}),
        // Автономный режим — только просьба: сервер всё равно проверит контур.
        ...(options.autonomous ? { autonomous: true } : {}),
        // Правила проекта: сервер берёт только известные имена файлов и кладёт
        // их в динамическую часть контекста, а не в кэш-префикс.
        ...(options.projectRules && options.projectRules.length > 0
          ? { projectRules: options.projectRules }
          : {}),
      }),
      signal: options.signal,
    });
  } catch (error: unknown) {
    // Отмена до ответа — штатное завершение: runAgent вернёт пустой stopped.
    if (options.signal?.aborted) {
      return { type: 'text', content: '', streamed: true, stopped: true };
    }
    throw error;
  }

  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? `Ошибка сервера (HTTP ${response.status})`);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('text/event-stream')) {
    return (await response.json()) as AgentChatResponse;
  }

  return readStream(response, options.onText, options.onReasoning);
}
