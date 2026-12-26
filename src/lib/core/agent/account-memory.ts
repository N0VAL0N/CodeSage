import type { AgentMessage } from './history';

/**
 * Долгая итерационная память аккаунта.
 *
 * Короткая история и факты сессии живут в KV под `sessionId`: новая сессия
 * (другой проект или новая вкладка) их не видит, и агент заново читает те же
 * файлы. Здесь — компактные записи «что просили → что сделали → какие файлы
 * трогали» на аккаунт. Записи детерминированные (без LLM), поэтому память не
 * тратит токены и не ломает кэш-префикс: она вставляется в хвост диалога перед
 * последним вопросом пользователя, а ведущие system-сообщения не меняются.
 */

export const ACCOUNT_MEMORY_PREFIX = '[ПАМЯТЬ АККАУНТА]';
export const MAX_ACCOUNT_MEMORY_ENTRIES = 12;
export const MAX_ACCOUNT_MEMORY_CHARS = 900;
export const MAX_ACCOUNT_MEMORY_REQUEST_CHARS = 180;
export const MAX_ACCOUNT_MEMORY_RESPONSE_CHARS = 260;
export const MAX_ACCOUNT_MEMORY_FILES = 8;

function oneLine(value: string, maxChars: number): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length > maxChars ? `${clean.slice(0, maxChars - 1)}…` : clean;
}

function toolFilePaths(messages: readonly AgentMessage[]): string[] {
  const files: string[] = [];
  const seen = new Set<string>();

  for (const message of messages) {
    for (const call of message.tool_calls ?? []) {
      if (!/^(?:read_file|create_file|append_file|delete_file|search_code|find_symbol)$/.test(
        call.function.name,
      )) {
        continue;
      }

      try {
        const parsed = JSON.parse(call.function.arguments || '{}') as { path?: unknown };
        if (typeof parsed.path !== 'string') continue;
        const path = parsed.path.trim();
        if (!path || seen.has(path)) continue;
        seen.add(path);
        files.push(path);
        if (files.length >= MAX_ACCOUNT_MEMORY_FILES) return files;
      } catch {
        // Битый JSON — не повод терять всю запись.
      }
    }
  }

  return files;
}

/**
 * Собирает одну строку памяти из последнего хода. Пустые ходы (только
 * tool_calls без финального текста, обрыв, системные сообщения) пропускаем.
 */
export function buildAccountMemoryEntry(messages: readonly AgentMessage[]): string | null {
  let lastUserIndex = -1;
  let request = '';

  messages.forEach((message, index) => {
    if (message.role !== 'user' || typeof message.content !== 'string') return;
    const text = message.content.replace(/^\[ПАМЯТЬ[^\]]*\]\s*/u, '').trim();
    if (!text) return;
    lastUserIndex = index;
    request = text;
  });

  if (lastUserIndex === -1 || !request) return null;

  let response = '';
  for (let index = messages.length - 1; index > lastUserIndex; index -= 1) {
    const message = messages[index];
    if (message.role !== 'assistant' || typeof message.content !== 'string') continue;
    const text = message.content.trim();
    if (text) {
      response = text;
      break;
    }
  }

  if (!response) return null;

  const turn = messages.slice(lastUserIndex + 1);
  const files = toolFilePaths(turn);
  const cleanRequest = oneLine(request, MAX_ACCOUNT_MEMORY_REQUEST_CHARS);
  const cleanResponse = oneLine(response, MAX_ACCOUNT_MEMORY_RESPONSE_CHARS);
  const fileNote = files.length > 0 ? ` Файлы: ${files.join(', ')}.` : '';
  const entry = oneLine(
    `Запрос: ${cleanRequest} → Результат: ${cleanResponse}${fileNote}`,
    MAX_ACCOUNT_MEMORY_CHARS,
  );

  return entry.length > 0 ? entry : null;
}

/** Текст блока памяти для модели. */
export function formatAccountMemory(facts: readonly string[]): string {
  const clean = facts.map((fact) => oneLine(fact, MAX_ACCOUNT_MEMORY_CHARS)).filter(Boolean);
  if (clean.length === 0) return '';

  return [
    `${ACCOUNT_MEMORY_PREFIX} Что уже делали в прошлых сессиях аккаунта:`,
    ...clean.map((fact) => `- ${fact}`),
    'Не перечитывай файлы, которые уже трогали, без необходимости; проверь изменения патчем или git_status.',
  ].join('\n');
}

/**
 * Вставляет память аккаунта перед последним вопросом пользователя. Ведущие
 * system-сообщения не трогаем (кэш-префикс), а хвост диалога получает только
 * одну дополнительную реплику; при повторных раундах инструментов она остаётся
 * на том же месте — перед вопросом, а не после tool-результатов.
 */
export function injectAccountMemory(
  messages: readonly AgentMessage[],
  facts: readonly string[],
): AgentMessage[] {
  const block = formatAccountMemory(facts);
  if (!block) return [...messages];

  let lastUserIndex = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === 'user') {
      lastUserIndex = index;
      break;
    }
  }

  if (lastUserIndex === -1) return [...messages];
  const alreadyInjected = messages.some(
    (message) => message.role === 'user' && message.content?.includes(ACCOUNT_MEMORY_PREFIX),
  );
  if (alreadyInjected) return [...messages];

  return [
    ...messages.slice(0, lastUserIndex),
    { role: 'user', content: block },
    ...messages.slice(lastUserIndex),
  ];
}
