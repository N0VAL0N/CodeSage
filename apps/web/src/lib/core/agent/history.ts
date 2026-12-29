/**
 * Гигиена истории диалога агента.
 *
 * DeepSeek кэширует префикс запроса, поэтому порядок операций важен:
 * 1) ведущие system-сообщения (payload.cachePrefix) не меняются никогда;
 * 2) сначала схлопываем дубликаты чтений файлов, и только потом сжимаем хвост —
 *    иначе сжатие сдвинет байты префикса и кэш обнулится.
 */

import { readKey, readPageKey } from '../../ide/file-page';

export type ChatRole = 'system' | 'user' | 'assistant' | 'tool';

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface AgentMessage {
  role: ChatRole;
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  /**
   * DeepSeek в thinking-режиме требует возвращать reasoning_content assistant-
   * сообщений в мульти-ходовом диалоге с tool_calls. Поле необязательное, но
   * если оно есть — сохраняем его до следующего запроса.
   */
  reasoning_content?: string | null;
}

/** Порог, после которого хвост истории сжимается в один факт. */
export const COMPACT_TRIGGER = 40;
/** Сколько последних сообщений оставляем как есть. */
const COMPACT_KEEP_RECENT = 12;

const SHORT_RESULT = 40;

/**
 * ContextPolicy (идея deepseek-multi-agent-plugin): окно истории, потолок
 * символов на сообщение и скрытие старых собственных высказываний. Исходный
 * system-prompt всегда остаётся первым и не обрезается — иначе рушится кэш.
 */
export interface ContextPolicy {
  /** Сколько последних сообщений диалога оставить; 0 — без ограничения. */
  window: number;
  /** Максимум символов в одном историческом сообщении; 0 — без ограничения. */
  maxChars: number;
  /** Скрыть старые assistant-высказывания без tool_calls (для дебатов). */
  hideOwnStatements: boolean;
}

export const DEFAULT_CONTEXT_POLICY: ContextPolicy = {
  window: 48,
  maxChars: 8_000,
  hideOwnStatements: false,
};

/** Потолок reasoning_content в истории: длинные мысли не должны дублировать контекст. */
export const MAX_MESSAGE_REASONING_CHARS = 12_000;

/**
 * Обрезка сообщения истории с явной подписью.
 *
 * Раньше здесь стояло молчаливое `…`: агент видел начало большого файла и
 * считал, что прочитал его целиком, а потом повторял `cat`. Теперь модель
 * видит, что показано M из N символов, и знает, что остаток берётся через
 * `read_file` с offset.
 */
function trimMessage(message: AgentMessage, maxChars: number): AgentMessage {
  if (
    maxChars <= 0 ||
    typeof message.content !== 'string' ||
    message.content.length <= maxChars
  ) {
    return message;
  }

  const total = message.content.length;
  return {
    ...message,
    content: `${message.content.slice(0, maxChars)}\n… [обрезано: показано ${maxChars} из ${total} символов — сообщение длиннее лимита истории; остаток читай частями через read_file с offset]`,
  };
}

/**
 * Применяет ContextPolicy к готовой истории.
 *
 * Leading system-сообщения не трогаем никогда (кэш-префикс); окно режется по
 * хвосту диалога, причём разрез не должен начинаться с tool-результата без
 * своего assistant(tool_calls). Скрытие старых assistant-реплик оставляет
 * последнюю — она обычно объясняет, что уже сделано.
 */
export function applyContextPolicy(
  messages: readonly AgentMessage[],
  policy: ContextPolicy = DEFAULT_CONTEXT_POLICY,
): AgentMessage[] {
  let headLength = 0;
  while (headLength < messages.length && messages[headLength].role === 'system') headLength += 1;

  const head = messages.slice(0, headLength);
  let dialogue = messages.slice(headLength);

  if (policy.hideOwnStatements) {
    let lastAssistant = -1;
    dialogue.forEach((message, index) => {
      if (message.role === 'assistant' && !(message.tool_calls && message.tool_calls.length > 0)) {
        lastAssistant = index;
      }
    });
    dialogue = dialogue.filter(
      (message, index) =>
        lastAssistant === index ||
        message.role !== 'assistant' ||
        (message.tool_calls && message.tool_calls.length > 0),
    );
  }

  if (policy.window > 0 && dialogue.length > policy.window) {
    let start = dialogue.length - policy.window;
    // Не оставляем результат инструмента без его assistant(tool_calls): DeepSeek
    // отвечает 400 на сироту, а окно не должно ломать валидность истории.
    while (start > 0 && dialogue[start].role === 'tool') start -= 1;
    dialogue = dialogue.slice(start);
  }

  return [...head, ...dialogue.map((message) => trimMessage(message, policy.maxChars))];
}

/**
 * Нужно ли выключить thinking на этот раунд. Если в истории есть assistant-
 * сообщения с tool_calls, но без reasoning_content (например, старая память или
 * ответ без reasoning), DeepSeek может вернуть 400. Честный fallback — disabled
 * на один раунд, а не падение всего диалога.
 */
export function needsThinkingFallback(messages: readonly AgentMessage[]): boolean {
  const hasToolCalls = messages.some(
    (message) => message.role === 'assistant' && (message.tool_calls?.length ?? 0) > 0,
  );
  if (!hasToolCalls) return false;

  return messages.some(
    (message) =>
      message.role === 'assistant' &&
      (typeof message.reasoning_content !== 'string' || message.reasoning_content.length === 0),
  );
}

interface ToolMeta {
  name: string;
  path: string | null;
  /** Страница `read_file` (offset, start/end, outline, symbol): разные фрагменты нужны все. */
  page: string;
}

function toolArgsFor(args: string): { path: string | null; page: string } {
  try {
    const parsed: unknown = JSON.parse(args || '{}');
    if (typeof parsed !== 'object' || parsed === null) return { path: null, page: '' };
    const record = parsed as Record<string, unknown>;
    const path = typeof record.path === 'string' && record.path.length > 0 ? record.path : null;
    return { path, page: readPageKey(record) };
  } catch {
    return { path: null, page: '' };
  }
}

function collectToolMeta(messages: readonly AgentMessage[]): Map<string, ToolMeta> {
  const meta = new Map<string, ToolMeta>();

  for (const message of messages) {
    for (const call of message.tool_calls ?? []) {
      const { path, page } = toolArgsFor(call.function.arguments);
      meta.set(call.id, { name: call.function.name, path, page });
    }
  }

  return meta;
}

function stubFor(meta: ToolMeta): string {
  const target = meta.path ? ` ${meta.path}${meta.page ? ` (${meta.page})` : ''}` : '';
  return `[${meta.name}${target}: результат уже был выше, актуальная версия ниже]`;
}

/** Ключ чтения: последняя страница каждого файла и каждая страница — отдельно. */
function readKeyFor(meta: ToolMeta): string | null {
  return meta.path ? readKey(meta.path, meta.page) : null;
}

/**
 * Оставляет только последнее чтение каждого файла (подход Cline).
 * Если агент прочитал App.tsx трижды, в контексте нужна одна — свежая — копия.
 *
 * Постраничное чтение (`read_file` с offset) — исключение: первая и вторая
 * страницы одного файла обе нужны, иначе модель теряет половину кода.
 */
export function dedupeFileReads(messages: readonly AgentMessage[]): AgentMessage[] {
  const meta = collectToolMeta(messages);

  const lastReadIndex = new Map<string, number>();
  const lastContentIndex = new Map<string, number>();

  messages.forEach((message, index) => {
    if (message.role !== 'tool') return;

    if (message.tool_call_id) {
      const info = meta.get(message.tool_call_id);
      const key = info?.name === 'read_file' ? readKeyFor(info) : null;
      if (key) lastReadIndex.set(key, index);
    }

    if (typeof message.content === 'string' && message.content.length > SHORT_RESULT) {
      lastContentIndex.set(message.content, index);
    }
  });

  return messages.map((message, index) => {
    if (message.role !== 'tool') return message;

    const info = message.tool_call_id ? meta.get(message.tool_call_id) : undefined;

    if (info?.name === 'read_file') {
      const key = readKeyFor(info);
      if (key && lastReadIndex.get(key) !== index) return { ...message, content: stubFor(info) };
    }

    if (
      typeof message.content === 'string' &&
      message.content.length > SHORT_RESULT &&
      lastContentIndex.get(message.content) !== index
    ) {
      return { ...message, content: stubFor(info ?? { name: 'tool', path: null, page: '' }) };
    }

    return message;
  });
}

/**
 * Актуальная версия файла уже лежит в истории как результат `read_file`.
 *
 * Новый запуск агента (следующее сообщение пользователя) не помнит `readPaths`,
 * поэтому без этой проверки модель платит за то же чтение ещё раз: именно так
 * после `github_create_repo` она заново перечитывала весь проект. Сверяем
 * содержимое, а не только путь: изменившийся файл читаем заново.
 */
export function hasFreshFileRead(
  messages: readonly AgentMessage[],
  path: string,
  content: string,
): boolean {
  const target = content.trim();
  if (!path || !target) return false;

  const meta = collectToolMeta(messages);
  for (const message of messages) {
    if (message.role !== 'tool' || typeof message.content !== 'string') continue;

    const info = message.tool_call_id ? meta.get(message.tool_call_id) : undefined;
    if (info?.name !== 'read_file' || info.path !== path) continue;
    if (message.content.trim() === target) return true;
  }

  return false;
}

export interface CompactionSplit {
  /** Ведущие system-сообщения: байт-в-байт те же, что и в кэш-префиксе. */
  head: AgentMessage[];
  dropped: AgentMessage[];
  keep: AgentMessage[];
}

/**
 * Делит историю так, чтобы можно было заменить dropped на один факт.
 *
 * Сначала ищем границу хода пользователя — это самый понятный разрез. Но один
 * ход может состоять из десятков tool-вызовов без нового `user`: тогда старого
 * правила не хватало, история переваливала за лимит и сервер отвечал 413.
 * Запасной вариант — любое не-`tool` сообщение: `keep` не должен начинаться с
 * результата инструмента без своего assistant(tool_calls), иначе DeepSeek
 * ответит 400.
 */
export function splitForCompaction(
  messages: readonly AgentMessage[],
  keepRecent: number = COMPACT_KEEP_RECENT,
): CompactionSplit | null {
  let headLength = 0;
  while (headLength < messages.length && messages[headLength].role === 'system') headLength += 1;

  const rest = messages.slice(headLength);
  if (rest.length <= keepRecent) return null;

  const lowerBound = Math.max(1, rest.length - keepRecent);

  const cutAt = (index: number): CompactionSplit => ({
    head: messages.slice(0, headLength),
    dropped: rest.slice(0, index),
    keep: rest.slice(index),
  });

  // 1. Идеальная граница — новый ход пользователя.
  for (let index = lowerBound; index < rest.length; index += 1) {
    if (rest[index].role === 'user') return cutAt(index);
  }

  // 2. Длинная серия инструментов: режем перед следующим assistant/user.
  for (let index = lowerBound; index < rest.length; index += 1) {
    if (rest[index].role !== 'tool') return cutAt(index);
  }

  // 3. Хвост целиком из tool-сообщений: отступаем к их assistant(tool_calls),
  //    чтобы не оставить результаты без вызова.
  for (let index = lowerBound - 1; index >= 1; index -= 1) {
    if (rest[index].role !== 'tool') return cutAt(index);
  }

  return null;
}

/**
 * Собранная история: префикс без изменений + факт-сводка + свежий хвост.
 * Сводка идёт ролью user: не все провайдеры принимают system в середине диалога.
 */
export function buildCompacted(
  head: readonly AgentMessage[],
  summary: string,
  keep: readonly AgentMessage[],
): AgentMessage[] {
  return [
    ...head,
    { role: 'user', content: `[ПАМЯТЬ] ${summary.trim()}` },
    ...keep,
  ];
}

/** Детерминированная сводка без LLM: что вызывали и какие файлы трогали. */
export function summarizeDropped(dropped: readonly AgentMessage[]): string {
  const meta = collectToolMeta(dropped);
  const tools = new Set<string>();
  const files = new Set<string>();

  for (const message of dropped) {
    if (message.role !== 'tool' || !message.tool_call_id) continue;
    const info = meta.get(message.tool_call_id);
    if (!info) continue;

    tools.add(info.name);
    if (info.path) files.add(info.path);
  }

  const parts = [`ранее обсуждено ${dropped.length} сообщений`];
  if (tools.size > 0) parts.push(`инструменты: ${[...tools].sort().join(', ')}`);
  if (files.size > 0) parts.push(`файлы: ${[...files].sort().join(', ')}`);

  return parts.join('; ');
}

/** Локальное сжатие: используется, когда сервер не вернул LLM-сводку. */
export function compactLocally(
  messages: readonly AgentMessage[],
  keepRecent: number = COMPACT_KEEP_RECENT,
): AgentMessage[] {
  const split = splitForCompaction(messages, keepRecent);
  if (!split) return [...messages];

  return buildCompacted(split.head, summarizeDropped(split.dropped), split.keep);
}

/** Сколько сообщений вообще принимаем с клиента. */
export const MAX_HISTORY_MESSAGES = 60;
/** Больше такого сообщения — уже не диалог, а залитый файл. */
export const MAX_MESSAGE_CHARS = 80_000;

/**
 * Свежий хвост истории перед строгой валидацией.
 *
 * Старый клиент или очень длинный ход может прислать больше
 * `MAX_HISTORY_MESSAGES`; отвечать 413 значит обрывать диалог на ровном месте.
 * Берём последние сообщения, но не начинаем с `tool` — результат без своего
 * вызова DeepSeek не примет.
 */
export function trimHistoryTail(
  raw: unknown,
  maxMessages: number = MAX_HISTORY_MESSAGES,
): unknown {
  if (!Array.isArray(raw) || raw.length <= maxMessages) return raw;

  const roleAt = (index: number): unknown => {
    const item = raw[index];
    return typeof item === 'object' && item !== null
      ? (item as Record<string, unknown>).role
      : undefined;
  };

  // Ведущие system — кэш-префикс и инструкция контура. Их нельзя терять:
  // enforceSystemMessages без первого system не восстановит скелет проекта.
  let headLength = 0;
  while (headLength < raw.length && roleAt(headLength) === 'system') headLength += 1;

  const dialogueBudget = Math.max(1, maxMessages - headLength);
  let start = Math.max(headLength, raw.length - dialogueBudget);

  while (start < raw.length && roleAt(start) === 'tool') start += 1;

  return [...raw.slice(0, headLength), ...raw.slice(start)];
}

/**
 * Валидация history из тела запроса: наружу уходит только то, что мы разобрали сами.
 * Без этого любой клиент мог прислать в DeepSeek произвольный JSON (и оплатить это нам).
 */
export function sanitizeHistory(raw: unknown): AgentMessage[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  if (raw.length > MAX_HISTORY_MESSAGES) return null;

  const messages: AgentMessage[] = [];

  for (const item of raw) {
    if (typeof item !== 'object' || item === null) return null;
    const record = item as Record<string, unknown>;

    const role = record.role;
    if (role !== 'system' && role !== 'user' && role !== 'assistant' && role !== 'tool') return null;

    const content = record.content;
    if (content !== null && typeof content !== 'string') return null;
    if (typeof content === 'string' && content.length > MAX_MESSAGE_CHARS) return null;

    const message: AgentMessage = { role, content: typeof content === 'string' ? content : null };

    if (Array.isArray(record.tool_calls)) {
      const calls: ToolCall[] = [];

      for (const call of record.tool_calls) {
        if (typeof call !== 'object' || call === null) return null;
        const rawCall = call as Record<string, unknown>;
        const fn = rawCall.function;
        if (typeof rawCall.id !== 'string' || typeof fn !== 'object' || fn === null) return null;

        const rawFn = fn as Record<string, unknown>;
        if (typeof rawFn.name !== 'string' || typeof rawFn.arguments !== 'string') return null;

        calls.push({
          id: rawCall.id,
          type: 'function',
          function: { name: rawFn.name, arguments: rawFn.arguments },
        });
      }

      if (calls.length > 0) message.tool_calls = calls;
    }

    if (typeof record.tool_call_id === 'string') message.tool_call_id = record.tool_call_id;

    const reasoning = record.reasoning_content;
    if (reasoning !== undefined && reasoning !== null && typeof reasoning !== 'string') return null;
    if (role === 'assistant' && typeof reasoning === 'string' && reasoning.length > 0) {
      message.reasoning_content = reasoning.slice(0, MAX_MESSAGE_REASONING_CHARS);
    }

    messages.push(message);
  }

  const pruned = pruneOrphanToolMessages(messages);
  // Диалог без единого user/assistant-сообщения — это не история, а способ пожечь токены.
  const hasDialogue = pruned.some(
    (message) => message.role === 'user' || message.role === 'assistant',
  );

  return hasDialogue ? pruned : null;
}

/**
 * DeepSeek отвечает 400 на tool-сообщение без своего assistant(tool_calls),
 * поэтому всё, что ссылается на неизвестный вызов, выкидываем.
 */
export function pruneOrphanToolMessages(messages: readonly AgentMessage[]): AgentMessage[] {
  const knownCalls = new Set<string>();
  const result: AgentMessage[] = [];

  for (const message of messages) {
    if (message.tool_call_id && !knownCalls.has(message.tool_call_id)) continue;

    for (const call of message.tool_calls ?? []) knownCalls.add(call.id);
    result.push(message);
  }

  return result;
}

/**
 * Дописывает ход диалога в короткую память клиента.
 *
 * Раньше клиент клал в историю только «текст пользователя + итоговый текст», и
 * следующий запрос не видел ни вызовов инструментов, ни их результатов: агент
 * «забывал» файлы, которые сам создал две секунды назад, и читал проект заново
 * (в KV при этом лежал полный ход — отсюда расхождение после перезагрузки).
 * Теперь в историю идёт весь `produced` прогона, а обрезка до
 * `MAX_HISTORY_MESSAGES` не оставляет ведущих `tool`-сообщений и
 * `assistant(tool_calls)` без результатов — иначе DeepSeek ответит 400.
 */
export function appendHistoryTurn(
  history: readonly AgentMessage[],
  userText: string,
  produced: readonly AgentMessage[] | undefined,
  fallback: { text: string; reasoning?: string },
  maxMessages: number = MAX_HISTORY_MESSAGES,
): AgentMessage[] {
  const turn: AgentMessage[] = [{ role: 'user', content: userText }];

  if (produced && produced.length > 0) {
    turn.push(...produced);
  } else {
    turn.push({
      role: 'assistant',
      content: fallback.text,
      ...(fallback.reasoning ? { reasoning_content: fallback.reasoning } : {}),
    });
  }

  const merged = [...history, ...turn];
  if (merged.length <= maxMessages) return merged;

  let start = merged.length - maxMessages;
  while (
    start < merged.length &&
    (merged[start].role === 'tool' ||
      (merged[start].role === 'assistant' && (merged[start].tool_calls?.length ?? 0) > 0))
  ) {
    start += 1;
  }

  return merged.slice(start);
}
