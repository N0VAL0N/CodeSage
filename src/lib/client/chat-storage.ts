import { getDefaultStorage, type SnapshotStorage } from "@/lib/ide/persistence";

/**
 * Локальная история чата: агент и наставник переживают перезагрузку вкладки
 * даже без сервера/KV. Ключ отдельный на сессию и вид чата, чтобы диалоги
 * разных проектов не смешивались.
 */

export type ChatKind = "agent" | "mentor";

export const CHAT_STORAGE_PREFIX = "codesage:chat:";
/** Сколько последних сообщений храним: это кэш интерфейса, а не архив. */
export const MAX_STORED_CHAT_ITEMS = 100;

interface StoredChat<Item> {
  version: 1;
  savedAt: number;
  items: Item[];
}

interface StatusfulItem {
  status: string;
}

export function chatStorageKey(sessionId: string, kind: ChatKind): string {
  return `${CHAT_STORAGE_PREFIX}${kind}:${sessionId}`;
}

function normalizeItems<T extends StatusfulItem>(items: readonly T[]): T[] {
  return items.slice(-MAX_STORED_CHAT_ITEMS).map((item) =>
    // Оборванный стрим после перезагрузки не должен выглядеть работающим.
    item.status === "streaming" ? { ...item, status: "done" } : item,
  );
}

export function saveChatItems<T extends StatusfulItem>(
  sessionId: string,
  kind: ChatKind,
  items: readonly T[],
  storage: SnapshotStorage | null = getDefaultStorage(),
  now: number = Date.now(),
): boolean {
  if (!storage) return false;

  let normalized = normalizeItems(items);
  if (normalized.length === 0) {
    clearChatItems(sessionId, kind, storage);
    return true;
  }

  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const payload: StoredChat<T> = { version: 1, savedAt: now, items: normalized };
      storage.setItem(chatStorageKey(sessionId, kind), JSON.stringify(payload));
      return true;
    } catch {
      // Переполнение квоты: отбрасываем самую старую половину и пробуем снова.
      if (normalized.length <= 1) return false;
      normalized = normalized.slice(Math.ceil(normalized.length / 2));
    }
  }

  return false;
}

export function loadChatItems<T extends StatusfulItem>(
  sessionId: string,
  kind: ChatKind,
  storage: SnapshotStorage | null = getDefaultStorage(),
): T[] {
  if (!storage) return [];

  try {
    const raw = storage.getItem(chatStorageKey(sessionId, kind));
    if (!raw) return [];

    const parsed = JSON.parse(raw) as Partial<StoredChat<T>>;
    if (parsed.version !== 1 || !Array.isArray(parsed.items)) return [];

    const items = parsed.items.filter(
      (item): item is T =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as { id?: unknown }).id === "string" &&
        typeof (item as { text?: unknown }).text === "string" &&
        typeof (item as { status?: unknown }).status === "string",
    );

    return items.length > 0 ? normalizeItems(items) : [];
  } catch {
    return [];
  }
}

export function clearChatItems(
  sessionId: string,
  kind: ChatKind,
  storage: SnapshotStorage | null = getDefaultStorage(),
): void {
  try {
    storage?.removeItem(chatStorageKey(sessionId, kind));
  } catch {
    // ignore
  }
}
