export interface SseEvent {
  event: string;
  data: string;
}

const SEPARATOR = /\r?\n\r?\n/;

/**
 * Разбирает один блок SSE (`event: ...\ndata: ...`) в событие.
 * Возвращает null, если в блоке нет данных (комментарий keep-alive и т.п.).
 */
export function parseSseBlock(block: string): SseEvent | null {
  let event = "message";
  const data: string[] = [];

  for (const rawLine of block.split("\n")) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;

    if (line.length === 0 || line.startsWith(":")) continue;

    if (line.startsWith("event:")) {
      event = line.slice("event:".length).trim();
      continue;
    }

    if (line.startsWith("data:")) {
      data.push(line.slice("data:".length).replace(/^ /, ""));
    }
  }

  if (data.length === 0) return null;

  return { event, data: data.join("\n") };
}

/**
 * Вынимает из буфера все завершённые события.
 * Хвост без разделителя возвращает в `rest` — его нужно склеить со следующим чанком.
 */
export function drainSse(buffer: string): { events: SseEvent[]; rest: string } {
  const events: SseEvent[] = [];
  let rest = buffer;

  for (;;) {
    const match = SEPARATOR.exec(rest);
    if (!match || match.index === undefined) break;

    const block = rest.slice(0, match.index);
    rest = rest.slice(match.index + match[0].length);

    const parsed = parseSseBlock(block);
    if (parsed) events.push(parsed);
  }

  return { events, rest };
}
