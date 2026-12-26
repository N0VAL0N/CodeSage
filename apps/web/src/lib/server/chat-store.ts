import {
  MAX_ACCOUNT_MEMORY_CHARS,
  MAX_ACCOUNT_MEMORY_ENTRIES,
} from '../core/agent/account-memory';
import {
  MAX_HISTORY_MESSAGES,
  MAX_MESSAGE_REASONING_CHARS,
  sanitizeHistory,
  type AgentMessage,
} from '../core/agent/history';
import { getKv, type KvStore } from './kv';

/**
 * Облачная память агента: короткая (последние сообщения диалога) и длинная (факты).
 *
 * В serverless нельзя опираться ни на файл SQLite, ни на Map процесса: запрос
 * следующего раунда может уехать в другой инстанс. Поэтому обе части живут в KV,
 * а сессии в памяти нужны только как быстрый кэш.
 */

/** Сколько последних сообщений держим в облаке одной сессии. */
export const MAX_STORED_MESSAGES = 120;
/** Сколько живёт история без активности. */
export const HISTORY_TTL_SEC = 60 * 60 * 24 * 7;
/** Одно сообщение храним усечённым: полный контекст всё равно ужимается на клиенте. */
export const MAX_STORED_MESSAGE_CHARS = 8_000;
/** Длинная память: несколько последних сжатых фактов. */
export const MAX_STORED_FACTS = 5;
export const MAX_FACT_CHARS = 500;

/** sessionId приходит из браузера и попадает в ключ Redis — только безопасный алфавит. */
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;
/** Идентификатор аккаунта короче sessionId (dev-id может быть любым), но тоже безопасный. */
const ACCOUNT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
/** Итерационная память аккаунта живёт дольше сессии: месяц без активности. */
export const ACCOUNT_MEMORY_TTL_SEC = 30 * 24 * 60 * 60;

export function isValidSessionId(id: unknown): id is string {
  return typeof id === 'string' && SESSION_ID_PATTERN.test(id);
}

export function isValidAccountId(id: unknown): id is string {
  return typeof id === 'string' && ACCOUNT_ID_PATTERN.test(id);
}

function historyKey(sessionId: string): string {
  return `codesage:chat:${sessionId}`;
}

function factsKey(sessionId: string): string {
  return `codesage:memory:${sessionId}`;
}

function planDigestKey(sessionId: string): string {
  return `codesage:plan-digest:${sessionId}`;
}

function accountMemoryKey(userId: string): string {
  return `codesage:account-memory:${userId}`;
}

/** Хеш плана — 8–64 hex-символа: клиент присылает короткий отпечаток, не план. */
const PLAN_DIGEST_PATTERN = /^[a-f0-9]{8,64}$/;

/**
 * Отпечаток плана сессии.
 *
 * План меняется локально на каждом выполненном шаге, и гонять его целиком в
 * каждом запросе — это токены. Здесь хранится только хеш: по нему сервер
 * понимает, к какому плану относится разговор, а `plan.enabled` в промпт не
 * добавляет ни символа. Кэш-префикс от этого не меняется.
 */
export async function savePlanDigest(
  sessionId: string,
  digest: string,
  store: KvStore = getKv(),
): Promise<void> {
  if (!isValidSessionId(sessionId) || !PLAN_DIGEST_PATTERN.test(digest)) return;
  await store.set(planDigestKey(sessionId), digest, HISTORY_TTL_SEC);
}

export async function loadPlanDigest(
  sessionId: string,
  store: KvStore = getKv(),
): Promise<string | null> {
  if (!isValidSessionId(sessionId)) return null;
  return store.get(planDigestKey(sessionId));
}

/**
 * Приводит сообщение к хранимому виду: system не пишем (префикс принадлежит клиенту),
 * длинный контент режем, ключи всегда в одном порядке — иначе сравнение «то же
 * сообщение или новое» начнёт врать и история задвоится.
 */
function toStored(message: AgentMessage): AgentMessage | null {
  if (message.role === 'system') return null;

  const content =
    typeof message.content === 'string' ? message.content.slice(0, MAX_STORED_MESSAGE_CHARS) : null;

  if (message.role === 'tool') {
    if (!message.tool_call_id) return null;
    return { role: 'tool', content, tool_call_id: message.tool_call_id };
  }

  const reasoning =
    message.role === 'assistant' &&
    typeof message.reasoning_content === 'string' &&
    message.reasoning_content.length > 0
      ? message.reasoning_content.slice(0, MAX_MESSAGE_REASONING_CHARS)
      : undefined;
  const reasoningField = reasoning ? { reasoning_content: reasoning } : {};

  if (message.role === 'assistant' && message.tool_calls && message.tool_calls.length > 0) {
    return { role: 'assistant', content, tool_calls: message.tool_calls, ...reasoningField };
  }

  return { role: message.role, content, ...reasoningField };
}

function parseStored(raw: string): AgentMessage | null {
  try {
    const parsed = JSON.parse(raw) as AgentMessage;
    if (!parsed || typeof parsed !== 'object') return null;
    return toStored(parsed);
  } catch {
    return null;
  }
}

function sameMessage(left: AgentMessage, right: AgentMessage): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function commonPrefixLength(stored: AgentMessage[], incoming: AgentMessage[]): number {
  const limit = Math.min(stored.length, incoming.length);
  let index = 0;
  while (index < limit && sameMessage(stored[index], incoming[index])) index += 1;
  return index;
}

async function readStored(sessionId: string, store: KvStore): Promise<AgentMessage[]> {
  const raw = await store.range(historyKey(sessionId), MAX_STORED_MESSAGES);
  return raw.map(parseStored).filter((message): message is AgentMessage => message !== null);
}

/**
 * Дописывает к сохранённой истории только новое.
 *
 * Если пришедшая история короче сохранённой — значит клиент или сервер её сжал,
 * и она становится каноном (иначе после Auto Compact в облаке остался бы мусор).
 */
export async function syncTurnHistory(
  sessionId: string,
  messages: readonly AgentMessage[],
  store: KvStore = getKv(),
): Promise<void> {
  if (!isValidSessionId(sessionId)) return;

  const incoming = messages
    .map(toStored)
    .filter((message): message is AgentMessage => message !== null);

  if (incoming.length === 0) return;

  const stored = await readStored(sessionId, store);
  const common = commonPrefixLength(stored, incoming);

  if (incoming.length >= stored.length && common === incoming.length) return;

  const key = historyKey(sessionId);

  if (incoming.length < stored.length) {
    // Сжатие: облако должно повторять рабочий контекст, а не историю целиком.
    await store.del(key);
    await store.push(key, incoming.map((message) => JSON.stringify(message)), {
      max: MAX_STORED_MESSAGES,
      ttlSec: HISTORY_TTL_SEC,
    });
    return;
  }

  const tail = incoming.slice(common).map((message) => JSON.stringify(message));
  await store.push(key, tail, { max: MAX_STORED_MESSAGES, ttlSec: HISTORY_TTL_SEC });
}

/** История для восстановления после перезагрузки: уже провалидированная и без сирот. */
export async function loadTurnHistory(
  sessionId: string,
  store: KvStore = getKv(),
): Promise<AgentMessage[]> {
  if (!isValidSessionId(sessionId)) return [];

  const stored = await readStored(sessionId, store);
  // sanitizeHistory не принимает больше MAX_HISTORY_MESSAGES: берём свежий хвост,
  // сироты-tool на стыке отсекает pruneOrphanToolMessages внутри.
  return sanitizeHistory(stored.slice(-MAX_HISTORY_MESSAGES)) ?? [];
}

/**
 * Длинная память сессии: сжатый факт уже впитал предыдущие, поэтому список
 * заменяется, а не растёт — иначе на пятом сжатии в промпт уедут дубли.
 */
export async function saveFacts(
  sessionId: string,
  facts: readonly string[],
  store: KvStore = getKv(),
): Promise<void> {
  if (!isValidSessionId(sessionId)) return;

  const clean = facts
    .map((fact) => fact.trim().slice(0, MAX_FACT_CHARS))
    .filter((fact) => fact.length > 0)
    .slice(-MAX_STORED_FACTS);

  const key = factsKey(sessionId);
  await store.del(key);

  if (clean.length === 0) return;
  await store.push(key, clean, { max: MAX_STORED_FACTS, ttlSec: HISTORY_TTL_SEC });
}

export async function loadFacts(sessionId: string, store: KvStore = getKv()): Promise<string[]> {
  if (!isValidSessionId(sessionId)) return [];
  return store.range(factsKey(sessionId), MAX_STORED_FACTS);
}

/** Итерационная память аккаунта: что уже делали в прошлых сессиях. */
export async function appendAccountMemory(
  userId: string,
  entry: string,
  store: KvStore = getKv(),
): Promise<void> {
  if (!isValidAccountId(userId)) return;

  const clean = entry.trim().slice(0, MAX_ACCOUNT_MEMORY_CHARS);
  if (!clean) return;

  await store.push(accountMemoryKey(userId), [clean], {
    max: MAX_ACCOUNT_MEMORY_ENTRIES,
    ttlSec: ACCOUNT_MEMORY_TTL_SEC,
  });
}

export async function loadAccountMemory(
  userId: string,
  store: KvStore = getKv(),
): Promise<string[]> {
  if (!isValidAccountId(userId)) return [];
  const facts = await store.range(accountMemoryKey(userId), MAX_ACCOUNT_MEMORY_ENTRIES);
  return facts.map((fact) => fact.trim()).filter(Boolean);
}

export async function clearAccountMemory(
  userId: string,
  store: KvStore = getKv(),
): Promise<void> {
  if (!isValidAccountId(userId)) return;
  await store.del(accountMemoryKey(userId));
}

/** Полный сброс памяти сессии (кнопка «новый чат» в интерфейсе). */
export async function clearSessionMemory(sessionId: string, store: KvStore = getKv()): Promise<void> {
  if (!isValidSessionId(sessionId)) return;
  await Promise.all([store.del(historyKey(sessionId)), store.del(factsKey(sessionId))]);
}
