/**
 * События инструментов и патчей для интерфейса. Вынесены из `runner.ts`, чтобы
 * `tool-runner.ts` мог отправлять их без циклического импорта раннера.
 */
export interface AgentToolEvent {
  kind: 'tool' | 'patch';
  name: string;
  detail: string;
  /** Полные аргументы вызова: по логу видно, что именно прислала модель. */
  args?: Record<string, unknown>;
  /** Сырой JSON аргументов, если он не разобрался. */
  rawArgs?: string;
  /** Ошибка разбора аргументов (битый/неполный JSON). */
  argumentError?: string;
}

/** Вызов инструмента, который можно попросить подтвердить у пользователя. */
export interface AgentToolCall {
  name: string;
  args: Record<string, unknown>;
  rawArgs?: string;
  argumentError?: string;
}

/**
 * Служебное событие идёт в структурный канал `onTool`; старые вызовы без него
 * получают прежнюю строку в `onChunk`. Так UI агента не смешивает шаги с
 * итоговым markdown-ответом, а обратная совместимость сохраняется.
 */
export function notifyTool(
  event: AgentToolEvent,
  onTool: ((event: AgentToolEvent) => void) | undefined,
  onChunk: (text: string) => void,
): void {
  if (onTool) {
    onTool(event);
    return;
  }

  onChunk(
    event.kind === 'tool'
      ? `[${event.name}] ${event.detail}`
      : `[patch] ${event.name}: ${event.detail}`,
  );
}
