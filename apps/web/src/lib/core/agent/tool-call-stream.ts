import { parseToolArguments } from './tool-args';

/**
 * Сборка tool_calls из SSE/stream-дельт.
 *
 * Модуль чистый и не зависит от OpenAI: вызывающий код передаёт дельты и
 * `finish_reason`. Валидация аргументов происходит только в `finalize()` —
 * после закрытия потока. Это принципиально: промежуточный JSON ещё неполный,
 * а при `finish_reason: length` вызов оборван и исполнять его нельзя.
 */

export interface AgentStreamToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** Сырой JSON, если аргументы пришли неполными: нужен для диагностики и повтора. */
  rawArgs?: string;
  /** Аргументы не разобраны как полный JSON-объект — вызов нельзя исполнять. */
  argumentError?: string;
}

export interface ToolCallDelta {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
}

export interface FinalizedToolCalls {
  toolCalls: AgentStreamToolCall[];
  finishReason: string | null;
  /** Ответ оборван лимитом вывода: валидных tool_calls нет. */
  truncated: boolean;
  /** Вызовы пришли, но финал потока — не `tool_calls` (например, `stop`). */
  incomplete: boolean;
}

/**
 * Только `tool_calls` считается финальным ответом с вызовами. `null` —
 * совместимость с провайдерами/моками, которые не присылают finish_reason;
 * `length` и `stop` блокируют исполнение.
 */
export function isFinalToolCallFinish(finishReason: string | null | undefined): boolean {
  return finishReason === 'tool_calls' || finishReason === null || finishReason === undefined;
}

export class ToolCallAccumulator {
  private readonly partials = new Map<number, { id: string; name: string; args: string }>();
  private finishReason: string | null = null;

  pushDelta(delta: ToolCallDelta): void {
    const index = delta.index ?? 0;
    const current = this.partials.get(index) ?? { id: '', name: '', args: '' };
    if (delta.id) current.id = delta.id;
    if (delta.function?.name) current.name = delta.function.name;
    if (delta.function?.arguments) current.args += delta.function.arguments;
    this.partials.set(index, current);
  }

  setFinishReason(reason: string | null | undefined): void {
    if (reason) this.finishReason = reason;
  }

  get finish(): string | null {
    return this.finishReason;
  }

  get hasPartials(): boolean {
    return this.partials.size > 0;
  }

  finalize(options: { interrupted?: boolean } = {}): FinalizedToolCalls {
    const finishReason = this.finishReason;
    const truncated = finishReason === 'length';

    if (options.interrupted || truncated || !isFinalToolCallFinish(finishReason)) {
      return {
        toolCalls: [],
        finishReason,
        truncated,
        incomplete: !options.interrupted && this.partials.size > 0,
      };
    }

    const toolCalls = [...this.partials.entries()]
      .sort(([left], [right]) => left - right)
      .flatMap(([index, call]): AgentStreamToolCall[] => {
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

    return { toolCalls, finishReason, truncated: false, incomplete: false };
  }
}
