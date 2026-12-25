import { describe, expect, it } from 'vitest';

import type { SnapshotStorage } from '@/lib/ide/persistence';
import {
  CHAT_STORAGE_PREFIX,
  clearChatItems,
  chatStorageKey,
  loadChatItems,
  saveChatItems,
} from '../chat-storage';

function memoryStorage(quotaChars: number = Number.MAX_SAFE_INTEGER) {
  const map = new Map<string, string>();
  const storage: SnapshotStorage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      if (value.length > quotaChars) throw new Error('QuotaExceededError');
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
  return { storage, map };
}

interface Item {
  id: string;
  role: 'user' | 'assistant';
  author: string;
  text: string;
  status: 'streaming' | 'done' | 'error';
}

describe('локальная история чата', () => {
  it('сохраняет и читает диалог под отдельным ключом вида и сессии', () => {
    const { storage, map } = memoryStorage();
    const items: Item[] = [
      { id: 'u1', role: 'user', author: 'ты', text: 'привет', status: 'done' },
      { id: 'a1', role: 'assistant', author: 'агент', text: 'готово', status: 'done' },
    ];

    expect(saveChatItems('s1', 'agent', items, storage, 42)).toBe(true);
    expect(map.has(chatStorageKey('s1', 'agent'))).toBe(true);
    expect(chatStorageKey('s1', 'agent').startsWith(CHAT_STORAGE_PREFIX)).toBe(true);
    expect(loadChatItems<Item>('s1', 'agent', storage)).toEqual(items);
    expect(loadChatItems<Item>('s1', 'mentor', storage)).toEqual([]);
    expect(loadChatItems<Item>('s2', 'agent', storage)).toEqual([]);
  });

  it('оборванный стрим после перезагрузки становится завершённым', () => {
    const { storage } = memoryStorage();
    const items: Item[] = [
      { id: 'u1', role: 'user', author: 'ты', text: 'задача', status: 'done' },
      { id: 'a1', role: 'assistant', author: 'агент', text: 'часть', status: 'streaming' },
    ];

    saveChatItems('s1', 'agent', items, storage);
    expect(loadChatItems<Item>('s1', 'agent', storage)[1].status).toBe('done');
  });

  it('отбрасывает старую половину, если не влезло в квоту, и чистится явно', () => {
    const { storage } = memoryStorage(900);
    const items: Item[] = Array.from({ length: 10 }, (_, index) => ({
      id: `m${index}`,
      role: index % 2 === 0 ? 'user' : 'assistant',
      author: 'кто-то',
      text: 'x'.repeat(80),
      status: 'done',
    }));

    expect(saveChatItems('s1', 'mentor', items, storage)).toBe(true);
    const restored = loadChatItems<Item>('s1', 'mentor', storage);
    expect(restored.length).toBeGreaterThan(0);
    expect(restored.length).toBeLessThan(10);
    expect(restored.at(-1)?.id).toBe('m9');

    clearChatItems('s1', 'mentor', storage);
    expect(loadChatItems<Item>('s1', 'mentor', storage)).toEqual([]);
  });

  it('не падает на мусоре и без storage', () => {
    const { storage, map } = memoryStorage();
    map.set(chatStorageKey('s1', 'agent'), 'not-json');
    expect(loadChatItems('s1', 'agent', storage)).toEqual([]);

    map.set(chatStorageKey('s1', 'agent'), JSON.stringify({ version: 2, items: [] }));
    expect(loadChatItems('s1', 'agent', storage)).toEqual([]);

    expect(loadChatItems('s1', 'agent', null)).toEqual([]);
    expect(saveChatItems('s1', 'agent', [], null)).toBe(false);
  });
});
