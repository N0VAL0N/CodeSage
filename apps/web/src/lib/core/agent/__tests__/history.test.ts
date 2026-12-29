import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CONTEXT_POLICY,
  MAX_HISTORY_MESSAGES,
  MAX_MESSAGE_REASONING_CHARS,
  appendHistoryTurn,
  applyContextPolicy,
  buildCompacted,
  compactLocally,
  dedupeFileReads,
  needsThinkingFallback,
  sanitizeHistory,
  splitForCompaction,
  summarizeDropped,
  trimHistoryTail,
  type AgentMessage,
} from '../history';


const PREFIX: AgentMessage = { role: 'system', content: '=== PROJECT SKELETON ===\nfiles: 2' };
const INSTRUCTION: AgentMessage = { role: 'system', content: 'Ты — инженер.' };

function readCall(id: string, path: string): AgentMessage {
  return {
    role: 'assistant',
    content: null,
    tool_calls: [{ id, type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path }) } }],
  };
}

function toolResult(id: string, content: string): AgentMessage {
  return { role: 'tool', tool_call_id: id, content };
}

describe('dedupeFileReads', () => {
  it('оставляет только последнее чтение каждого файла', () => {
    const messages: AgentMessage[] = [
      PREFIX,
      INSTRUCTION,
      { role: 'user', content: 'посмотри App' },
      readCall('a1', 'src/App.tsx'),
      toolResult('a1', 'СТАРЫЙ App'),
      readCall('a2', 'src/App.tsx'),
      toolResult('a2', 'НОВЫЙ App'),
      readCall('a3', 'src/App.tsx'),
      toolResult('a3', 'СВЕЖИЙ App'),
    ];

    const result = dedupeFileReads(messages);

    expect(result[0]).toBe(PREFIX);
    expect(result[1]).toBe(INSTRUCTION);
    expect(String(result[4].content)).toContain('актуальная версия ниже');
    expect(String(result[6].content)).toContain('актуальная версия ниже');
    expect(result[8].content).toBe('СВЕЖИЙ App');
    expect(result).toHaveLength(messages.length);
  });

  it('не трогает короткие подтверждения инструментов', () => {
    const messages: AgentMessage[] = [
      PREFIX,
      { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'create_file', arguments: '{"path":"src/App.tsx","content":"x"}' } }] },
      toolResult('c1', '✅ Создан src/App.tsx'),
      { role: 'assistant', content: null, tool_calls: [{ id: 'c2', type: 'function', function: { name: 'create_file', arguments: '{"path":"src/main.tsx","content":"y"}' } }] },
      toolResult('c2', '✅ Создан src/main.tsx'),
    ];

    const result = dedupeFileReads(messages);

    expect(result[2].content).toBe('✅ Создан src/App.tsx');
    expect(result[4].content).toBe('✅ Создан src/main.tsx');
  });

  it('схлопывает одинаковые длинные результаты', () => {
    const long = 'x'.repeat(200);
    const messages: AgentMessage[] = [
      PREFIX,
      toolResult('t1', long),
      toolResult('t2', long),
    ];

    const result = dedupeFileReads(messages);

    expect(result[1].content).not.toBe(long);
    expect(result[2].content).toBe(long);
  });

  it('не выкидывает вторую страницу того же файла: offset — часть ключа чтения', () => {
    const page1 = 'x'.repeat(120);
    const page2 = 'y'.repeat(120);
    const pageCall = (id: string, offset: number): AgentMessage => ({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id,
          type: 'function',
          function: { name: 'read_file', arguments: JSON.stringify({ path: 'src/Big.tsx', offset }) },
        },
      ],
    });
    const messages: AgentMessage[] = [
      PREFIX,
      pageCall('p1', 0),
      toolResult('p1', page1),
      pageCall('p2', 120),
      toolResult('p2', page2),
    ];

    const result = dedupeFileReads(messages);

    expect(result[2].content).toBe(page1);
    expect(result[4].content).toBe(page2);
  });

  it('повтор той же страницы схлопывается, как и полное чтение', () => {
    const page1 = 'x'.repeat(120);
    const pageCall = (id: string): AgentMessage => ({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id,
          type: 'function',
          function: { name: 'read_file', arguments: JSON.stringify({ path: 'src/Big.tsx', offset: 120 }) },
        },
      ],
    });
    const messages: AgentMessage[] = [
      PREFIX,
      pageCall('p1'),
      toolResult('p1', 'старая страница'),
      pageCall('p2'),
      toolResult('p2', page1),
    ];

    const result = dedupeFileReads(messages);

    expect(String(result[2].content)).toContain('актуальная версия ниже');
    expect(result[4].content).toBe(page1);
  });

  it('разные срезы по строкам одного файла не считаются повтором', () => {
    const linesCall = (id: string, start: number, end: number): AgentMessage => ({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id,
          type: 'function',
          function: {
            name: 'read_file',
            arguments: JSON.stringify({ path: 'src/Big.tsx', start, end }),
          },
        },
      ],
    });
    const messages: AgentMessage[] = [
      PREFIX,
      linesCall('l1', 1, 20),
      toolResult('l1', 'x'.repeat(120)),
      linesCall('l2', 21, 40),
      toolResult('l2', 'y'.repeat(120)),
      linesCall('l3', 1, 20),
      toolResult('l3', 'z'.repeat(120)),
    ];

    const result = dedupeFileReads(messages);

    // Первый срез устарел (его прочитали заново), второй и третий — разные фрагменты.
    expect(String(result[2].content)).toContain('актуальная версия ниже');
    expect(result[4].content).toBe('y'.repeat(120));
    expect(result[6].content).toBe('z'.repeat(120));
  });
});

describe('splitForCompaction', () => {
  it('не режет маленькую историю', () => {
    const messages: AgentMessage[] = [PREFIX, INSTRUCTION, { role: 'user', content: 'привет' }];
    expect(splitForCompaction(messages, 12)).toBeNull();
  });

  it('сохраняет префикс и режет по границе хода пользователя', () => {
    const messages: AgentMessage[] = [PREFIX, INSTRUCTION];
    for (let turn = 0; turn < 6; turn += 1) {
      messages.push({ role: 'user', content: `задача ${turn}` });
      messages.push(readCall(`call-${turn}`, `src/file-${turn}.ts`));
      messages.push(toolResult(`call-${turn}`, `код ${turn}`));
      messages.push({ role: 'assistant', content: `ответ ${turn}` });
    }

    const split = splitForCompaction(messages, 6);

    expect(split).not.toBeNull();
    if (!split) return;

    expect(split.head).toEqual([PREFIX, INSTRUCTION]);
    expect(split.dropped.length).toBeGreaterThan(0);
    expect(split.keep[0].role).toBe('user');
    expect(split.head.length + split.dropped.length + split.keep.length).toBe(messages.length);
  });

  it('режет длинную серию инструментов без нового хода пользователя', () => {
    const messages: AgentMessage[] = [PREFIX, { role: 'user', content: 'одна большая задача' }];

    for (let step = 0; step < 30; step += 1) {
      messages.push(readCall(`call-${step}`, `src/file-${step}.ts`));
      messages.push(toolResult(`call-${step}`, `код ${step}`));
    }

    const split = splitForCompaction(messages, 12);

    expect(split).not.toBeNull();
    if (!split) return;

    expect(split.keep[0].role).not.toBe('tool');
    expect(split.head.length + split.dropped.length + split.keep.length).toBe(messages.length);

    // Хвост остаётся валидным: у каждого tool есть свой assistant(tool_calls).
    const compacted = compactLocally(messages, 12);
    expect(sanitizeHistory(compacted)).not.toBeNull();
  });

  it('возвращает null, если кроме system и tool-результатов резать нечего', () => {
    const messages: AgentMessage[] = [
      PREFIX,
      toolResult('c1', 'код'),
      toolResult('c2', 'код'),
      toolResult('c3', 'код'),
    ];

    expect(splitForCompaction(messages, 2)).toBeNull();
  });
});

describe('compactLocally и сводка', () => {
  it('заменяет старые сообщения одним фактом, не трогая префикс', () => {
    const messages: AgentMessage[] = [PREFIX, INSTRUCTION];
    for (let turn = 0; turn < 8; turn += 1) {
      messages.push({ role: 'user', content: `задача ${turn}` });
      messages.push(readCall(`call-${turn}`, `src/file-${turn}.ts`));
      messages.push(toolResult(`call-${turn}`, `код ${turn}`));
      messages.push({ role: 'assistant', content: `ответ ${turn}` });
    }

    const compacted = compactLocally(messages, 4);

    expect(compacted[0]).toBe(PREFIX);
    expect(compacted[1]).toBe(INSTRUCTION);
    expect(compacted[2].content).toContain('[ПАМЯТЬ]');
    expect(compacted.length).toBeLessThan(messages.length);
    // Префикс остался байт-в-байт: кэш промпта не сбит.
    expect(JSON.stringify(compacted.slice(0, 2))).toBe(JSON.stringify(messages.slice(0, 2)));
  });

  it('сводка перечисляет инструменты и файлы', () => {
    const dropped: AgentMessage[] = [
      { role: 'user', content: 'прочитай App' },
      readCall('r1', 'src/App.tsx'),
      toolResult('r1', 'код App'),
    ];

    const summary = summarizeDropped(dropped);

    expect(summary).toContain('read_file');
    expect(summary).toContain('src/App.tsx');
  });

  it('buildCompacted вставляет сводку ролью user и сохраняет хвост', () => {
    const head = [PREFIX];
    const keep: AgentMessage[] = [{ role: 'user', content: 'свежая задача' }];

    const result = buildCompacted(head, 'сделали X', keep);

    expect(result[0]).toBe(PREFIX);
    expect(result[1]).toEqual({ role: 'user', content: '[ПАМЯТЬ] сделали X' });
    expect(result[2]).toBe(keep[0]);
  });
});

describe('sanitizeHistory', () => {
  it('отбрасывает всё, что не похоже на сообщение диалога', () => {
    expect(sanitizeHistory(null)).toBeNull();
    expect(sanitizeHistory([])).toBeNull();
    expect(sanitizeHistory([{ role: 'hacker', content: 'x' }])).toBeNull();
    expect(sanitizeHistory([{ role: 'user', content: { evil: true } }])).toBeNull();
    expect(
      sanitizeHistory([
        { role: 'assistant', content: null, tool_calls: [{ id: 'a', function: { name: 'read_file' } }] },
      ]),
    ).toBeNull();
  });

  it('выкидывает слишком длинную историю', () => {
    const history = Array.from({ length: 61 }, (_, index) => ({
      role: 'user',
      content: `сообщение ${index}`,
    }));

    expect(sanitizeHistory(history)).toBeNull();
  });

  it('перед валидацией оставляет свежий хвост и не начинает с tool', () => {
    const history = [
      { role: 'user', content: 'старое' },
      { role: 'tool', tool_call_id: 'c1', content: 'результат' },
      ...Array.from({ length: 60 }, (_, index) => ({
        role: 'user',
        content: `сообщение ${index}`,
      })),
    ];

    const trimmed = trimHistoryTail(history, 60);

    expect(Array.isArray(trimmed)).toBe(true);
    if (!Array.isArray(trimmed)) return;

    expect(trimmed).toHaveLength(60);
    expect(trimmed[0].role).toBe('user');
    expect(trimmed.at(-1)?.content).toBe('сообщение 59');
    expect(sanitizeHistory(trimmed)).not.toBeNull();
  });

  it('не выбрасывает system-префикс при обрезке длинного диалога', () => {
    const history = [
      PREFIX,
      INSTRUCTION,
      ...Array.from({ length: 61 }, (_, index) => ({
        role: 'user',
        content: `сообщение ${index}`,
      })),
    ];

    const trimmed = trimHistoryTail(history, 60);

    expect(Array.isArray(trimmed)).toBe(true);
    if (!Array.isArray(trimmed)) return;

    expect(trimmed).toHaveLength(60);
    expect(trimmed[0]).toEqual(PREFIX);
    expect(trimmed[1]).toEqual(INSTRUCTION);
    expect(trimmed.at(-1)?.content).toBe('сообщение 60');
    expect(sanitizeHistory(trimmed)).not.toBeNull();
  });

  it('сохраняет валидные сообщения и их tool_calls', () => {
    const raw = [
      { role: 'system', content: 'префикс' },
      { role: 'user', content: 'прочитай App' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'read_file', arguments: '{"path":"src/App.tsx"}' } }],
      },
      { role: 'tool', tool_call_id: 'call-1', content: 'код' },
    ];

    const parsed = sanitizeHistory(raw);

    expect(parsed).toHaveLength(4);
    expect(parsed?.[2].tool_calls?.[0].function.name).toBe('read_file');
    expect(parsed?.[3]).toEqual({ role: 'tool', tool_call_id: 'call-1', content: 'код' });
  });

  it('убирает tool-сообщения без своего вызова (DeepSeek иначе отвечает 400)', () => {
    const raw = [
      { role: 'system', content: 'префикс' },
      { role: 'tool', tool_call_id: 'ghost', content: 'сирота' },
      { role: 'user', content: 'привет' },
    ];

    const parsed = sanitizeHistory(raw);

    expect(parsed?.map((message) => message.role)).toEqual(['system', 'user']);
  });

  it('не принимает историю из одних system-сообщений', () => {
    const raw = [
      { role: 'system', content: 'префикс' },
      { role: 'tool', tool_call_id: 'ghost', content: 'сирота' },
    ];

    expect(sanitizeHistory(raw)).toBeNull();
  });

  it('сохраняет reasoning_content assistant-сообщений и режет слишком длинный', () => {
    const parsed = sanitizeHistory([
      { role: 'user', content: 'проверь' },
      {
        role: 'assistant',
        content: null,
        reasoning_content: 'думаю про App',
        tool_calls: [
          {
            id: 'call-1',
            type: 'function',
            function: { name: 'read_file', arguments: '{"path":"src/App.tsx"}' },
          },
        ],
      },
    ]);

    expect(parsed?.[1].reasoning_content).toBe('думаю про App');

    const huge = sanitizeHistory([
      { role: 'user', content: 'проверь' },
      { role: 'assistant', content: 'ответ', reasoning_content: 'x'.repeat(MAX_MESSAGE_REASONING_CHARS + 10) },
    ]);
    expect(huge?.[1].reasoning_content).toHaveLength(MAX_MESSAGE_REASONING_CHARS);
  });
});

describe('ContextPolicy', () => {
  it('оставляет ведущий system-префикс и режет только хвост диалога', () => {
    const messages: AgentMessage[] = [PREFIX, INSTRUCTION];

    for (let index = 0; index < 10; index += 1) {
      messages.push({ role: 'user', content: `задача ${index}` });
      messages.push({ role: 'assistant', content: `ответ ${index}` });
    }

    const result = applyContextPolicy(messages, {
      window: 4,
      maxChars: 8_000,
      hideOwnStatements: false,
    });

    expect(result[0]).toBe(PREFIX);
    expect(result[1]).toBe(INSTRUCTION);
    expect(result).toHaveLength(6);
    expect(result[2].content).toBe('задача 8');
    expect(result.at(-1)?.content).toBe('ответ 9');
  });

  it('не оставляет tool-результат без assistant(tool_calls) на границе окна', () => {
    const messages: AgentMessage[] = [
      PREFIX,
      PREFIX,
      { role: 'user', content: 'старт' },
      readCall('c1', 'src/App.tsx'),
      toolResult('c1', 'код App'),
      { role: 'assistant', content: 'итог' },
    ];

    const result = applyContextPolicy(messages, {
      window: 2,
      maxChars: 8_000,
      hideOwnStatements: false,
    });

    expect(result.slice(2).map((message) => message.role)).toEqual([
      'assistant',
      'tool',
      'assistant',
    ]);
    expect(result[3].content).toBe('код App');
  });

  it('обрезает длинные исторические сообщения и умеет скрывать старые реплики', () => {
    const long = 'x'.repeat(120);
    const messages: AgentMessage[] = [
      PREFIX,
      { role: 'user', content: 'первый вопрос' },
      { role: 'assistant', content: 'старый ответ' },
      { role: 'user', content: 'второй вопрос' },
      { role: 'assistant', content: 'новый ответ' },
      readCall('c1', 'src/App.tsx'),
      toolResult('c1', long),
    ];

    const result = applyContextPolicy(messages, {
      window: 0,
      maxChars: 50,
      hideOwnStatements: true,
    });

    expect(result[0]).toBe(PREFIX);
    expect(result.some((message) => message.content === 'старый ответ')).toBe(false);
    expect(result.some((message) => message.content === 'новый ответ')).toBe(true);
    const trimmed = String(result.at(-1)?.content);
    expect(trimmed.startsWith('x'.repeat(50))).toBe(true);
    // Обрезка больше не молчаливая: модель видит, сколько показано из скольки.
    expect(trimmed).toContain('обрезано: показано 50 из 120 символов');
    expect(trimmed).toContain('read_file с offset');
    expect(DEFAULT_CONTEXT_POLICY.window).toBeGreaterThan(0);
    expect(DEFAULT_CONTEXT_POLICY.hideOwnStatements).toBe(false);
  });
});

describe('needsThinkingFallback', () => {
  it('не выключает thinking, пока tool_calls в истории нет', () => {
    expect(needsThinkingFallback([{ role: 'user', content: 'привет' }])).toBe(false);
  });

  it('выключает thinking, если assistant(tool_calls) без reasoning_content', () => {
    const messages: AgentMessage[] = [
      { role: 'user', content: 'прочитай' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call-1',
            type: 'function',
            function: { name: 'read_file', arguments: '{"path":"src/App.tsx"}' },
          },
        ],
      },
    ];

    expect(needsThinkingFallback(messages)).toBe(true);
    expect(
      needsThinkingFallback([{ ...messages[1], reasoning_content: 'думаю' }, ...messages.slice(0, 1)]),
    ).toBe(false);
  });
});

describe('appendHistoryTurn', () => {
  it('кладёт в память весь ход: вызовы инструментов и их результаты', () => {
    const produced: AgentMessage[] = [
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'c1',
            type: 'function',
            function: { name: 'create_file', arguments: '{"path":"src/App.tsx","content":"..."}' },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'c1', content: 'Успех: файл src/App.tsx создан.' },
      { role: 'assistant', content: 'Готово.' },
    ];

    const history = appendHistoryTurn([], 'создай App', produced, { text: 'Готово.' });

    expect(history).toHaveLength(4);
    expect(history[0]).toEqual({ role: 'user', content: 'создай App' });
    expect(history[2]).toEqual({ role: 'tool', tool_call_id: 'c1', content: 'Успех: файл src/App.tsx создан.' });
    expect(history[3].content).toBe('Готово.');
  });

  it('без produced пишет прежнюю пару «вопрос — итоговый текст»', () => {
    const history = appendHistoryTurn([], 'привет', undefined, { text: 'Ответ', reasoning: 'думал' });

    expect(history).toEqual([
      { role: 'user', content: 'привет' },
      { role: 'assistant', content: 'Ответ', reasoning_content: 'думал' },
    ]);
  });

  it('обрезка не оставляет ведущих tool-сообщений и вызовов без результатов', () => {
    const produced: AgentMessage[] = [
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'c1',
            type: 'function',
            function: { name: 'read_file', arguments: '{"path":"src/App.tsx"}' },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'c1', content: 'код' },
      { role: 'assistant', content: 'итог' },
    ];

    const full = appendHistoryTurn([], 'запрос', produced, { text: 'итог' });
    expect(full).toHaveLength(4);
    expect(full[2].role).toBe('tool');

    // Окно в 2 сообщения не может начинаться с tool или с вызова без результата.
    const tail = appendHistoryTurn([], 'запрос', produced, { text: 'итог' }, 2);
    expect(tail).toEqual([{ role: 'assistant', content: 'итог' }]);
  });

  it('длинная история режется до MAX_HISTORY_MESSAGES, хвост остаётся свежим', () => {
    const long: AgentMessage[] = Array.from({ length: MAX_HISTORY_MESSAGES }, (_, index) => ({
      role: 'assistant' as const,
      content: `ход ${index}`,
    }));

    const trimmed = appendHistoryTurn(long, 'запрос', undefined, { text: 'ответ' });

    expect(trimmed).toHaveLength(MAX_HISTORY_MESSAGES);
    expect(trimmed[trimmed.length - 1].content).toBe('ответ');
    expect(trimmed.some((message) => message.content === 'ход 0')).toBe(false);
  });
});

