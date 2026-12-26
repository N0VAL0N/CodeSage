import { describe, it, expect } from 'vitest';
import {
  MAX_STORED_MESSAGE_CHARS,
  appendAccountMemory,
  clearAccountMemory,
  clearSessionMemory,
  isValidAccountId,
  isValidSessionId,
  loadAccountMemory,
  loadFacts,
  loadTurnHistory,
  saveFacts,
  syncTurnHistory,
} from '../chat-store';
import { createMemoryKv } from '../kv';
import { MAX_HISTORY_MESSAGES, type AgentMessage } from '../../core/agent/history';

const SESSION = 'sess_1234567890';

const user: AgentMessage = { role: 'user', content: 'поправь App.tsx' };
const assistant: AgentMessage = { role: 'assistant', content: 'готово' };
const toolCall: AgentMessage = {
  role: 'assistant',
  content: null,
  tool_calls: [
    { id: 'call_1', type: 'function', function: { name: 'read_file', arguments: '{"path":"src/App.tsx"}' } },
  ],
};
const toolResult: AgentMessage = { role: 'tool', tool_call_id: 'call_1', content: 'export default 1' };

describe('isValidSessionId', () => {
  it('пропускает безопасный алфавит и режет остальное', () => {
    expect(isValidSessionId(SESSION)).toBe(true);
    expect(isValidSessionId('short')).toBe(false);
    expect(isValidSessionId('codesage:chat:1')).toBe(false);
    expect(isValidSessionId(42)).toBe(false);
  });
});

describe('account memory', () => {
  it('хранит итерационную память по аккаунту и чистит её', async () => {
    const store = createMemoryKv();

    expect(isValidAccountId('user-1')).toBe(true);
    expect(isValidAccountId('codesage:memory:1')).toBe(false);

    await appendAccountMemory('user-1', 'Запрос: форма → Результат: готова.', store);
    await appendAccountMemory('user-2', 'Запрос: другая → Результат: готово.', store);

    expect(await loadAccountMemory('user-1', store)).toEqual([
      'Запрос: форма → Результат: готова.',
    ]);
    expect(await loadAccountMemory('user-2', store)).toHaveLength(1);

    await clearAccountMemory('user-1', store);
    expect(await loadAccountMemory('user-1', store)).toEqual([]);
    expect(await loadAccountMemory('user-2', store)).toHaveLength(1);
  });

  it('не пишет в чужие ключи и ограничивает список', async () => {
    const store = createMemoryKv();

    await appendAccountMemory('bad user', 'нельзя', store);
    expect(await loadAccountMemory('bad user', store)).toEqual([]);

    for (let index = 0; index < 20; index += 1) {
      await appendAccountMemory('user-1', `факт ${index}`, store);
    }

    const facts = await loadAccountMemory('user-1', store);
    expect(facts).toHaveLength(12);
    expect(facts.at(-1)).toBe('факт 19');
  });
});

describe('syncTurnHistory', () => {
  it('дописывает только новое и не дублирует повторный запрос', async () => {
    const store = createMemoryKv();

    await syncTurnHistory(SESSION, [user, assistant], store);
    await syncTurnHistory(SESSION, [user, assistant], store); // повтор (ретрай) — не дублируем
    await syncTurnHistory(SESSION, [user, assistant, { role: 'user', content: 'ещё' }, assistant], store);

    const history = await loadTurnHistory(SESSION, store);
    expect(history.map((message) => message.content)).toEqual([
      'поправь App.tsx',
      'готово',
      'ещё',
      'готово',
    ]);
  });

  it('не сохраняет system-сообщения: префикс принадлежит клиенту', async () => {
    const store = createMemoryKv();

    await syncTurnHistory(
      SESSION,
      [{ role: 'system', content: 'ПРЕФИКС' }, user, assistant],
      store,
    );

    const history = await loadTurnHistory(SESSION, store);
    expect(history.some((message) => message.role === 'system')).toBe(false);
    expect(history).toHaveLength(2);
  });

  it('сохраняет связку assistant(tool_calls) + tool, чтобы память была валидной', async () => {
    const store = createMemoryKv();

    await syncTurnHistory(SESSION, [user, toolCall, toolResult], store);

    const history = await loadTurnHistory(SESSION, store);
    expect(history).toHaveLength(3);
    expect(history[1].tool_calls?.[0].id).toBe('call_1');
    expect(history[2].tool_call_id).toBe('call_1');
  });

  it('сохраняет reasoning_content assistant-сообщения для следующего раунда', async () => {
    const store = createMemoryKv();

    await syncTurnHistory(
      SESSION,
      [user, { ...toolCall, reasoning_content: 'сначала проверю App' }, toolResult],
      store,
    );

    const history = await loadTurnHistory(SESSION, store);
    expect(history[1].reasoning_content).toBe('сначала проверю App');
  });

  it('когда история сжалась — перезаписывает облако, а не дописывает', async () => {
    const store = createMemoryKv();

    await syncTurnHistory(SESSION, [user, assistant, user, assistant], store);
    // Auto Compact оставил только сводку и свежий ход.
    await syncTurnHistory(SESSION, [{ role: 'user', content: '[ПАМЯТЬ] сделано' }, assistant], store);

    const history = await loadTurnHistory(SESSION, store);
    expect(history.map((message) => message.content)).toEqual(['[ПАМЯТЬ] сделано', 'готово']);
  });

  it('усекает слишком длинный текст сообщения', async () => {
    const store = createMemoryKv();
    const long = 'x'.repeat(MAX_STORED_MESSAGE_CHARS + 500);

    await syncTurnHistory(SESSION, [{ role: 'user', content: long }], store);

    const history = await loadTurnHistory(SESSION, store);
    expect(history[0].content?.length).toBe(MAX_STORED_MESSAGE_CHARS);
  });

  it('игнорирует невалидный sessionId и не пишет в чужие ключи', async () => {
    const store = createMemoryKv();

    await syncTurnHistory('bad', [user, assistant], store);
    await syncTurnHistory('codesage:chat:other', [user, assistant], store);

    expect(await loadTurnHistory('bad', store)).toEqual([]);
  });

  it('на длинной истории отдаёт только свежий хвост в пределах лимита', async () => {
    const store = createMemoryKv();
    const long: AgentMessage[] = [];
    for (let index = 0; index < 80; index += 1) {
      long.push({ role: 'user', content: `вопрос ${index}` });
      long.push({ role: 'assistant', content: `ответ ${index}` });
    }

    await syncTurnHistory(SESSION, long, store);

    const history = await loadTurnHistory(SESSION, store);
    expect(history.length).toBeLessThanOrEqual(MAX_HISTORY_MESSAGES);
    expect(history.at(-1)?.content).toBe('ответ 79');
  });
});

describe('длинная память', () => {
  it('saveFacts заменяет прошлый факт, а не копит дубли', async () => {
    const store = createMemoryKv();

    await saveFacts(SESSION, ['первый факт'], store);
    await saveFacts(SESSION, ['второй факт'], store);

    expect(await loadFacts(SESSION, store)).toEqual(['второй факт']);
  });

  it('clearSessionMemory очищает и историю, и факты', async () => {
    const store = createMemoryKv();

    await syncTurnHistory(SESSION, [user, assistant], store);
    await saveFacts(SESSION, ['факт'], store);
    await clearSessionMemory(SESSION, store);

    expect(await loadTurnHistory(SESSION, store)).toEqual([]);
    expect(await loadFacts(SESSION, store)).toEqual([]);
  });
});
