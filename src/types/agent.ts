import type { PlanStep } from '../lib/core/types';
import type { BudgetState } from '../lib/core/agent/budget';
import type { LoopKind } from '../lib/core/agent/loop-guard';

interface AgentHistoryToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

// Запрос от клиента к /api/agent/chat
export interface AgentChatRequest {
  /** true — ответ приходит SSE-потоком (message/usage/tool_calls/done). */
  stream?: boolean;
  history: Array<{
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string | null;
    tool_calls?: AgentHistoryToolCall[];
    tool_call_id?: string;
    /** DeepSeek thinking-mode: assistant-сообщения возвращают свой reasoning. */
    reasoning_content?: string | null;
  }>;
}

export interface AgentToolCallResult {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** Сырой JSON аргументов, если он не разобрался (для диагностики). */
  rawArgs?: string;
  /** Аргументы неполные/невалидные — инструмент исполнять нельзя. */
  argumentError?: string;
}

// Ответ от сервера
export interface AgentChatResponse {
  type: 'text' | 'tool_calls';
  content?: string;       // Если type === 'text'
  /** Reasoning-дельта модели: интерфейс показывает её свёрнутым блоком. */
  reasoning?: string;
  /** Сервер оборвал рассуждение: оно превысило лимит без вызова инструмента. */
  reasoningLimitHit?: boolean;
  /** Сервер оборвал поток из-за петли в рассуждении или ответе. */
  loopDetected?: LoopKind;
  /** Recovery-подсказка для раннера после петли. */
  loopMessage?: string;
  /** Ответ модели оборван по лимиту вывода: tool_calls не исполнять. */
  truncated?: boolean;
  toolCalls?: AgentToolCallResult[]; // Если type === 'tool_calls'
  /** Сервер сам сжал старую часть истории: клиенту нужно заменить её этим фактом. */
  compacted?: {
    summary: string;
    droppedCount: number;
  };
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    prompt_cache_hit_tokens: number;
    prompt_cache_miss_tokens: number;
  };
  /**
   * Остаток недельной квоты после этого запроса. Поля нет, если KV недоступен —
   * тогда интерфейс не рисует шкалу, а не врёт про «безлимит».
   */
  budget?: BudgetState;
}

// Запрос на генерацию плана
export interface GeneratePlanRequest {
  userTask: string;
  skeletonText: string;
  policyMd?: string;
}

// Ответ с планом
export interface GeneratePlanResponse {
  steps: Omit<PlanStep, 'id' | 'status' | 'result' | 'tokensUsed'>[];
}