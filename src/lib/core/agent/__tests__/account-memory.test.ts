import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_MEMORY_PREFIX,
  buildAccountMemoryEntry,
  formatAccountMemory,
  injectAccountMemory,
  MAX_ACCOUNT_MEMORY_CHARS,
  MAX_ACCOUNT_MEMORY_ENTRIES,
} from '../account-memory';
import type { AgentMessage } from '../history';

function toolCall(id: string, name: string, args: Record<string, unknown>): AgentMessage {
  return {
    role: 'assistant',
    content: null,
    tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
  };
}

describe('account memory', () => {
  it('собирает запрос, результат и файлы последнего хода', () => {
    const messages: AgentMessage[] = [
      { role: 'user', content: 'добавь форму' },
      toolCall('c1', 'read_file', { path: 'src/App.tsx' }),
      { role: 'tool', tool_call_id: 'c1', content: 'код' },
      toolCall('c2', 'create_file', { path: 'src/Form.tsx', content: '...' }),
      { role: 'assistant', content: 'Форма готова.' },
    ];

    const entry = buildAccountMemoryEntry(messages);

    expect(entry).toContain('Запрос: добавь форму');
    expect(entry).toContain('Результат: Форма готова.');
    expect(entry).toContain('Файлы: src/App.tsx, src/Form.tsx');
  });

  it('не сохраняет ход без финального текста и режет длину', () => {
    expect(
      buildAccountMemoryEntry([
        { role: 'user', content: 'сделай' },
        toolCall('c1', 'read_file', { path: 'src/App.tsx' }),
      ]),
    ).toBeNull();

    const long = buildAccountMemoryEntry([
      { role: 'user', content: 'x'.repeat(1_000) },
      { role: 'assistant', content: 'y'.repeat(2_000) },
    ]);

    expect(long).not.toBeNull();
    expect(long!.length).toBeLessThanOrEqual(MAX_ACCOUNT_MEMORY_CHARS);
  });

  it('вставляет память перед последним вопросом, не трогая system-префикс', () => {
    const messages: AgentMessage[] = [
      { role: 'system', content: 'ПРЕФИКС' },
      { role: 'user', content: 'старый вопрос' },
      { role: 'assistant', content: 'старый ответ' },
      { role: 'user', content: 'новый вопрос' },
    ];

    const injected = injectAccountMemory(messages, ['Запрос: старый → Результат: готово.']);

    expect(injected[0]).toEqual({ role: 'system', content: 'ПРЕФИКС' });
    expect(injected[1].content).toBe('старый вопрос');
    expect(injected.at(-2)?.role).toBe('user');
    expect(injected.at(-2)?.content).toContain(ACCOUNT_MEMORY_PREFIX);
    expect(injected.at(-1)?.content).toBe('новый вопрос');
  });

  it('не дублирует память и не падает без фактов', () => {
    const messages: AgentMessage[] = [{ role: 'user', content: 'вопрос' }];

    expect(injectAccountMemory(messages, [])).toEqual(messages);
    expect(formatAccountMemory([])).toBe('');

    const once = injectAccountMemory(messages, Array.from({ length: MAX_ACCOUNT_MEMORY_ENTRIES }, (_, i) => `факт ${i}`));
    expect(injectAccountMemory(once, ['факт'])).toEqual(once);
  });
});
