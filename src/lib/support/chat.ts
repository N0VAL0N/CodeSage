import {
  SUPPORT_MAX_MESSAGE_CHARS,
  SUPPORT_MAX_MESSAGES,
  matchFaq,
} from "./knowledge";

/**
 * Разбор истории чата поддержки. Чистые функции: их использует роут и тесты,
 * чтобы битый JSON не превращался в произвольный промпт, а история не росла.
 */

export interface SupportMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * Оставляет только реплики двух ролей, обрезает историю и длины сообщений.
 * Последняя реплика обязана быть вопросом пользователя — иначе `null`.
 */
export function parseSupportMessages(input: unknown): SupportMessage[] | null {
  if (!Array.isArray(input)) return null;

  const messages: SupportMessage[] = [];

  for (const item of input.slice(-SUPPORT_MAX_MESSAGES)) {
    if (typeof item !== "object" || item === null) continue;
    const raw = item as { role?: unknown; content?: unknown };
    if (raw.role !== "user" && raw.role !== "assistant") continue;
    if (typeof raw.content !== "string") continue;

    const content = raw.content.trim().slice(0, SUPPORT_MAX_MESSAGE_CHARS);
    if (content.length === 0) continue;

    messages.push({ role: raw.role, content });
  }

  if (messages.length === 0) return null;
  if (messages[messages.length - 1].role !== "user") return null;

  return messages;
}

/**
 * Мгновенный ответ по базе знаний на последний вопрос: если совпадение есть,
 * модель не вызывается и токены не тратятся.
 */
export function faqAnswer(messages: SupportMessage[]): string | null {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user") return null;

  return matchFaq(last.content)?.answer ?? null;
}
