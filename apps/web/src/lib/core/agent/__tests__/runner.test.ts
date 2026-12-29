import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  MAX_GRAPH_CONTEXT_CHARS,
  MAX_RUN_COMMITS,
  runAgent,
  type AgentToolEvent,
} from '../runner';
import { MAX_REASONING_CHARS } from '../action-guard';
import { PLAN_STEP_DONE_EVENT } from '../plan-events';
import { MAX_FILE_CHUNK_CHARS } from '../tool-args';
import type { CodeSageEngine } from '../../../ide/engine';

interface FakeEngine {
  engine: CodeSageEngine;
  store: Record<string, string>;
}

function createEngine(files: Record<string, string>): FakeEngine {
  const store = { ...files };

  const engine = {
    readFileSync: (path: string) => (path in store ? store[path] : null),
    readFile: async (path: string) => store[path] ?? null,
    writeFile: async (path: string, content: string) => {
      store[path] = content;
      return { exitCode: 0, output: '' };
    },
    deleteFile: async (path: string) => {
      if (!(path in store)) return { exitCode: 1, output: `Не удалось удалить ${path}.` };
      delete store[path];
      return { exitCode: 0, output: `Файл ${path} удалён.` };
    },
    runCommand: async () => ({ exitCode: 0, output: '' }),
    getPreviewHtml: async () => '<html></html>',
    gitCommit: async () => ({ exitCode: 0, output: 'коммит создан' }),
    getAllFiles: () => Object.keys(store),
  };

  return { engine: engine as unknown as CodeSageEngine, store };
}

interface ChatRequestBody {
  history: Array<{
    role: string;
    content: string | null;
    tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
    tool_call_id?: string;
    reasoning_content?: string | null;
  }>;
  contour?: string;
  final?: boolean;
  autonomous?: boolean;
}

function mockChat(responses: unknown[]): ChatRequestBody[] {
  const requests: ChatRequestBody[] = [];

  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body)) as ChatRequestBody);
      const next = responses.shift();
      if (!next) throw new Error('лишний запрос к модели');
      return new Response(JSON.stringify(next), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );

  return requests;
}

const PAYLOAD = { cachePrefix: '=== PROJECT SKELETON ===\nfiles: 1', dynamicPart: '', estimatedTokens: 10 };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('runAgent', () => {
  it('применяет патч в файл, указанный перед блоком', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'const count = 0;' });
    mockChat([
      {
        type: 'text',
        content: [
          'Готово.',
          '',
          'src/App.tsx',
          '<<<<<<< SEARCH',
          'const count = 0;',
          '=======',
          'const count = 1;',
          '>>>>>>> REPLACE',
        ].join('\n'),
      },
    ]);

    const chunks: string[] = [];
    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'поставь 1',
      onChunk: (chunk) => chunks.push(chunk),
    });

    expect(result.text).toContain('Готово');
    expect(result.applied).toEqual([{ filePath: 'src/App.tsx', ok: true }]);
    expect(store['src/App.tsx']).toBe('const count = 1;');
    expect(chunks.some((line) => line.includes('src/App.tsx'))).toBe(true);
  });

  it('дедуплицирует повторные чтения файла перед отправкой', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код App' });
    const requests = mockChat([
      {
        type: 'tool_calls',
        toolCalls: [
          { id: 'r1', name: 'read_file', args: { path: 'src/App.tsx' } },
          { id: 'r2', name: 'read_file', args: { path: 'src/App.tsx' } },
        ],
      },
      { type: 'text', content: 'Файл посмотрел.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'посмотри App',
      onChunk: () => {},
    });

    expect(result.text).toBe('Файл посмотрел.');
    expect(requests).toHaveLength(2);

    const toolResults = requests[1].history.filter((message) => message.role === 'tool');
    expect(toolResults).toHaveLength(2);
    expect(toolResults[0].content).toContain('актуальная версия ниже');
    expect(toolResults[1].content).toBe('код App');

    // Кэш-префикс не тронут: первый system-месседж байт-в-байт как в payload.
    expect(requests[0].history[0]).toEqual({ role: 'system', content: PAYLOAD.cachePrefix });
    expect(requests[1].history[0]).toEqual({ role: 'system', content: PAYLOAD.cachePrefix });
  });

  it('сообщает, если файла из патча нет в песочнице', async () => {
    const { engine } = createEngine({});
    mockChat([
      {
        type: 'text',
        content: ['src/Ghost.tsx', '<<<<<<< SEARCH', 'a', '=======', 'b', '>>>>>>> REPLACE'].join('\n'),
      },
    ]);

    const logs: string[] = [];
    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'поправь Ghost',
      onChunk: (line) => logs.push(line),
    });

    expect(result.applied[0]).toMatchObject({ filePath: 'src/Ghost.tsx', ok: false });
    expect(logs.some((line) => line.includes('не найден'))).toBe(true);
  });
describe('контуры в runAgent', () => {
  it('по умолчанию работает dev_solo и передаёт контур на сервер', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([{ type: 'text', content: 'Готово.' }]);

    await runAgent({ engine, payload: PAYLOAD, userMessage: 'привет', onChunk: () => {} });

    expect(requests[0].contour).toBe('dev_solo');
  });

  it('в контуре наставника create_file не выполняется даже если модель его вызвала', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'c1', name: 'create_file', args: { path: 'src/New.tsx', content: 'export const value = 1;' } }],
      },
      { type: 'text', content: 'Сделай сам.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'создай файл',
      onChunk: () => {},
      contour: 'learn_with_teacher',
    });

    expect(requests[0].contour).toBe('learn_with_teacher');
    expect('src/New.tsx' in store).toBe(false);
    expect(result.text).toBe('Сделай сам.');

    const toolResult = requests[1].history.find((message) => message.role === 'tool');
    expect(toolResult?.content).toContain('недоступен');
    expect(toolResult?.content).toContain('read_file');
  });

  it('в контуре наставника патч — предложение, а не правка файла', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'const count = 0;' });
    mockChat([
      {
        type: 'text',
        content: [
          'Замени 0 на 1 и объясни, зачем.',
          '',
          'src/App.tsx',
          '<<<<<<< SEARCH',
          'const count = 0;',
          '=======',
          'const count = 1;',
          '>>>>>>> REPLACE',
        ].join('\n'),
      },
    ]);

    const logs: string[] = [];
    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'поставь 1',
      onChunk: (line) => logs.push(line),
      contour: 'learn_with_teacher',
    });

    expect(result.applied).toEqual([]);
    expect(store['src/App.tsx']).toBe('const count = 0;');
    expect(logs.some((line) => line.includes('не применяются'))).toBe(true);
    // Патч не теряется: интерфейс покажет его диффом с кнопкой «Применить».
    expect(result.patches).toHaveLength(1);
  });

  it("в режиме propose не пишет файл и отдаёт патчи интерфейсу", async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'const count = 0;' });
    mockChat([
      {
        type: 'text',
        content: [
          'Правка готова.',
          '',
          'src/App.tsx',
          '<<<<<<< SEARCH',
          'const count = 0;',
          '=======',
          'const count = 5;',
          '>>>>>>> REPLACE',
        ].join('\n'),
      },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'поставь 5',
      onChunk: () => {},
      patchMode: 'propose',
    });

    expect(result.applied).toEqual([]);
    expect(result.patches).toEqual([
      expect.objectContaining({ filePath: 'src/App.tsx', replace: 'const count = 5;' }),
    ]);
    expect(store['src/App.tsx']).toBe('const count = 0;');
  });
});

});


describe('шаг общего плана', () => {
  it('подмешивает шаг в user-сообщение, не меняя кэш-префикс', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([{ type: 'text', content: 'Готово.' }]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'почини кнопку',
      onChunk: () => {},
      planStep: {
        seq: 2,
        total: 3,
        title: 'Проверить обработчик',
        instruction: 'Открой src/App.tsx и найди onClick.',
        substeps: ['Прочитай src/App.tsx', 'Замени onClick на handleClick'],
      },
    });

    expect(result.text).toBe('Готово.');
    expect(requests[0].history[0]).toEqual({ role: 'system', content: PAYLOAD.cachePrefix });
    const user = requests[0].history.find((message) => message.role === 'user');
    expect(user?.content).toContain('почини кнопку');
    expect(user?.content).toContain('шаг 2 из 3');
    expect(user?.content).toContain('Проверить обработчик');
    expect(user?.content).toContain('Микро-план шага');
    expect(user?.content).toContain('Замени onClick на handleClick');
  });

  it('в обычном режиме не принимает «сейчас создам» за выполненный шаг', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      { type: 'text', content: 'Сейчас создам компонент и исправлю ошибку.' },
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'c1', name: 'create_file', args: { path: 'src/New.tsx', content: 'export const value = 1;' } }],
      },
      { type: 'text', content: 'Готово.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'создай компонент',
      onChunk: () => {},
      planStep: {
        seq: 1,
        total: 1,
        title: 'Создать компонент',
        instruction: 'Создай src/New.tsx.',
        substeps: ['Создай src/New.tsx', 'Проверь сборку'],
      },
    });

    expect(requests).toHaveLength(3);
    const reminder = requests[1].history.filter((message) => message.role === 'user').at(-1);
    expect(reminder?.content).toContain('не вызвал ни одного инструмента');
    expect(reminder?.content).toContain('Не отвечай текстом о том, что собираешься сделать');
    expect(reminder?.content).toContain('Создай src/New.tsx');
    expect(store['src/New.tsx']).toBe('export const value = 1;');
    expect(result.text).toBe('Готово.');
    expect(result.incompleteStep).toBeUndefined();
  });
});

describe('SSE-стрим агента', () => {
  it('отдаёт текст по кускам и не дублирует его в onChunk', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const body = [
          'event: message',
          'data: {"text":"Готово"}',
          '',
          'event: message',
          'data: {"text":": правка не нужна."}',
          '',
          'event: usage',
          'data: {"prompt_tokens":10,"completion_tokens":3,"prompt_cache_hit_tokens":7,"prompt_cache_miss_tokens":3}',
          '',
          'event: done',
          'data: {"aborted":false}',
          '',
          '',
        ].join('\n');

        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }),
    );

    const chunks: string[] = [];
    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'проверь',
      onChunk: (chunk) => chunks.push(chunk),
    });

    expect(result.text).toBe('Готово: правка не нужна.');
    expect(chunks).toEqual(['Готово', ': правка не нужна.']);
    expect(result.usage).toMatchObject({ promptTokens: 10, cacheHitTokens: 7 });
  });

  it('отделяет reasoning и служебные шаги от итогового текста', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'const count = 0;' });
    let call = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        call += 1;
        const body =
          call === 1
            ? [
                'event: reasoning',
                'data: {"text":"сначала"}',
                '',
                'event: tool_calls',
                'data: {"toolCalls":[{"id":"r1","name":"read_file","args":{"path":"src/App.tsx"}}]}',
                '',
                'event: done',
                'data: {"aborted":false}',
                '',
                '',
              ].join('\n')
            : [
                'event: reasoning',
                'data: {"text":"готово"}',
                '',
                'event: message',
                'data: {"text":"Готово.\\n\\nsrc/App.tsx\\n```tsx\\n<<<<<<< SEARCH\\nconst count = 0;\\n=======\\nconst count = 1;\\n>>>>>>> REPLACE\\n```"}',
                '',
                'event: done',
                'data: {"aborted":false}',
                '',
                '',
              ].join('\n');

        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }),
    );

    const chunks: string[] = [];
    const thinking: string[] = [];
    const tools: AgentToolEvent[] = [];
    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'поставь 1',
      onChunk: (chunk) => chunks.push(chunk),
      onThinking: (chunk) => thinking.push(chunk),
      onTool: (event) => tools.push(event),
      patchMode: 'propose',
    });

    expect(thinking).toEqual(['сначала', 'готово']);
    expect(chunks.join('')).not.toContain('[read_file]');
    expect(tools[0]).toMatchObject({ kind: 'tool', name: 'read_file' });
    expect(result.text).toBe('Готово.');
    expect(result.text).not.toContain('SEARCH');
    expect(result.patches).toHaveLength(1);
  });

  it('понимает SSE-событие reasoning_limit и требует действие', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    let call = 0;
    const requests: ChatRequestBody[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        requests.push(JSON.parse(String(init?.body)) as ChatRequestBody);
        call += 1;

        if (call === 1) {
          const body = [
            'event: reasoning_limit',
            'data: {}',
            '',
            'event: done',
            'data: {"aborted":false,"reasoningLimitHit":true}',
            '',
            '',
          ].join('\n');
          return new Response(body, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }

        const payload =
          call === 2
            ? {
                type: 'tool_calls',
                toolCalls: [{ id: 'r1', name: 'read_file', args: { path: 'src/App.tsx' } }],
              }
            : { type: 'text', content: 'Прочитал.' };
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'почини приложение',
      onChunk: () => {},
      autonomous: true,
      planSteps: [{ id: 'step-1', seq: 1, total: 1, title: 'Прочитать App', instruction: 'Открой src/App.tsx' }],
    });

    expect(requests).toHaveLength(3);
    const reminder = requests[1].history.filter((message) => message.role === 'user').at(-1);
    expect(reminder?.content).toContain('Сначала сделай, потом думай');
    expect(result.completedPlanSteps).toEqual([{ id: 'step-1', result: 'Прочитал.' }]);
  });

  it('остановленный поток возвращает stopped без ошибки', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const body = [
          'event: message',
          'data: {"text":"Начал"}',
          '',
          'event: done',
          'data: {"aborted":true}',
          '',
          '',
        ].join('\n');

        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }),
    );

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'долго',
      onChunk: () => {},
    });

    expect(result.stopped).toBe(true);
    expect(result.text).toBe('Начал');
  });
});

describe('живые правки и подтверждения', () => {
  it('применяет SSE-патч по мере потока и отдаёт событие onPatch без дублей', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'const count = 0;' });
    const message = (text: string) => `event: message\ndata: ${JSON.stringify({ text })}\n\n`;
    const pieces = [
      message('Готово.\n\nsrc/App.tsx\n<<<<<<< SEARCH\nconst count = 0;\n=======\nconst count = 1;\n'),
      message('>>>>>>> REPLACE\n'),
      'event: done\ndata: {"aborted":false}\n\n',
    ];
    const encoder = new TextEncoder();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const body = new ReadableStream({
          start(controller) {
            for (const piece of pieces) controller.enqueue(encoder.encode(piece));
            controller.close();
          },
        });
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }),
    );

    const patches: unknown[] = [];
    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'поставь 1',
      onChunk: () => {},
      onPatch: (event) => patches.push(event),
    });

    expect(patches).toHaveLength(1);
    expect(patches[0]).toMatchObject({ applied: true, ok: true, filePath: 'src/App.tsx' });
    expect(result.applied).toEqual([{ filePath: 'src/App.tsx', ok: true }]);
    expect(result.patches).toHaveLength(1);
    expect(store['src/App.tsx']).toBe('const count = 1;');
  });

  it('в режиме propose не трогает файл и не шлёт live-событие', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'const count = 0;' });
    const message = (text: string) => `event: message\ndata: ${JSON.stringify({ text })}\n\n`;
    const body = [
      message('src/App.tsx\n<<<<<<< SEARCH\nconst count = 0;\n=======\nconst count = 5;\n>>>>>>> REPLACE\n'),
      'event: done\ndata: {"aborted":false}\n\n',
    ].join('');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })),
    );

    const patches: unknown[] = [];
    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'поставь 5',
      onChunk: () => {},
      onPatch: (event) => patches.push(event),
      patchMode: 'propose',
    });

    expect(patches).toEqual([]);
    expect(result.applied).toEqual([]);
    expect(result.patches).toHaveLength(1);
    expect(store['src/App.tsx']).toBe('const count = 0;');
  });

  it('отклонённый пользователем инструмент не выполняется', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'c1', name: 'create_file', args: { path: 'src/New.tsx', content: 'export const value = 1;' } }],
      },
      { type: 'text', content: 'Понял, файл не создаю.' },
    ]);

    const calls: string[] = [];
    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'создай файл',
      onChunk: () => {},
      approveTool: (call) => {
        calls.push(call.name);
        return false;
      },
    });

    expect(calls).toEqual(['create_file']);
    expect('src/New.tsx' in store).toBe(false);
    expect(result.text).toBe('Понял, файл не создаю.');
    const toolResult = requests[1].history.find((message) => message.role === 'tool');
    expect(toolResult?.content).toContain('отклонил');
  });

  it('разрешённый пользователем инструмент выполняется как обычно', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });
    mockChat([
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'c1', name: 'create_file', args: { path: 'src/New.tsx', content: 'export const value = 1;' } }],
      },
      { type: 'text', content: 'Готово.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'создай файл',
      onChunk: () => {},
      approveTool: () => true,
    });

    expect(result.text).toBe('Готово.');
    expect(store['src/New.tsx']).toBe('export const value = 1;');
  });
});

describe('удаление файлов агентом', () => {
  it('вызывает delete_file, считает это действием и сообщает результат', async () => {
    const { engine, store } = createEngine({
      'src/App.tsx': 'код',
      'src/OldCounter.tsx': 'старый счётчик',
    });
    const requests = mockChat([
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'd1', name: 'delete_file', args: { path: 'src/OldCounter.tsx' } }],
      },
      { type: 'text', content: 'Старый компонент удалён.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'убери старый счётчик',
      onChunk: () => {},
      planStep: {
        seq: 1,
        total: 1,
        title: 'Удалить мёртвый код',
        instruction: 'Удали src/OldCounter.tsx.',
        substeps: ['Удали src/OldCounter.tsx'],
      },
    });

    expect('src/OldCounter.tsx' in store).toBe(false);
    expect(result.text).toBe('Старый компонент удалён.');
    const toolResult = requests[1].history
      .filter((message) => message.role === 'tool')
      .find((message) => message.tool_call_id === 'd1');
    expect(toolResult?.content).toContain('удалён');
    expect(toolResult?.content).toContain('откатом чекпоинта');
  });
});

describe('без лимита шагов', () => {
  it('проходит больше десяти раундов инструментов и заканчивает текстом', async () => {
    const files = Object.fromEntries(
      Array.from({ length: 12 }, (_, index) => [`src/File${index}.tsx`, `код ${index}`]),
    );
    const { engine } = createEngine(files);
    const toolRounds = Array.from({ length: 12 }, (_, index) => ({
      type: 'tool_calls',
      toolCalls: [{ id: `r${index}`, name: 'read_file', args: { path: `src/File${index}.tsx` } }],
    }));
    const requests = mockChat([...toolRounds, { type: 'text', content: 'Прочитал всё, правок нет.' }]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'изучи проект',
      onChunk: () => {},
    });

    // Старый лимит 10 раундов обрывал работу на этом месте. Теперь раунды
    // не считаются: агент останавливается только на текстовом ответе.
    expect(requests).toHaveLength(13);
    expect(result.text).toBe('Прочитал всё, правок нет.');
    expect(result).not.toHaveProperty('truncated');
  });

  it('не читает один и тот же файл повторно в следующих раундах', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'большой код App' });
    const requests = mockChat([
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'r1', name: 'read_file', args: { path: 'src/App.tsx' } }],
      },
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'r2', name: 'read_file', args: { path: 'src/App.tsx' } }],
      },
      { type: 'text', content: 'Файл уже прочитан.' },
    ]);

    await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'посмотри App',
      onChunk: () => {},
    });

    const secondRoundTool = requests[2].history
      .filter((message) => message.role === 'tool')
      .find((message) => message.tool_call_id === 'r2');
    expect(secondRoundTool?.content).toContain('уже прочитан');
    expect(secondRoundTool?.content).not.toContain('большой код App');
  });

  it('передаёт граф зависимостей в первом контексте и обрезает его до лимита', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([{ type: 'text', content: 'Готово.' }]);
    const hugeGraph = `src/App.tsx -> src/View.tsx\n${'x'.repeat(MAX_GRAPH_CONTEXT_CHARS + 100)}`;

    await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'проверь',
      onChunk: () => {},
      projectGraph: hugeGraph,
    });

    const user = requests[0].history.find((message) => message.role === 'user');
    expect(user?.content).toContain('Граф зависимостей проекта');
    expect(user?.content).toContain('src/App.tsx -> src/View.tsx');
    expect(user?.content).toContain('граф обрезан');
    expect(user?.content?.length ?? 0).toBeLessThan(MAX_GRAPH_CONTEXT_CHARS + 500);
  });

  it('не повторяет start_preview, пока файлы не менялись', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      { type: 'tool_calls', toolCalls: [{ id: 'p1', name: 'start_preview', args: {} }] },
      { type: 'tool_calls', toolCalls: [{ id: 'p2', name: 'start_preview', args: {} }] },
      { type: 'text', content: 'Готово.' },
    ]);

    await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'собери',
      onChunk: () => {},
    });

    const secondPreview = requests[2].history
      .filter((message) => message.role === 'tool')
      .find((message) => message.tool_call_id === 'p2');
    expect(secondPreview?.content).toContain('уже актуален');
  });

  it('не повторяет browser_snapshot, пока файлы не менялись', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    (engine as unknown as { domSnapshot: () => Promise<string | null> }).domSnapshot = async () =>
      'viewport: 1280×720\nbody [0]';
    const requests = mockChat([
      { type: 'tool_calls', toolCalls: [{ id: 's1', name: 'browser_snapshot', args: {} }] },
      { type: 'tool_calls', toolCalls: [{ id: 's2', name: 'browser_snapshot', args: {} }] },
      { type: 'text', content: 'Готово.' },
    ]);

    await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'посмотри страницу',
      onChunk: () => {},
    });

    const secondSnapshot = requests[2].history
      .filter((message) => message.role === 'tool')
      .find((message) => message.tool_call_id === 's2');
    expect(secondSnapshot?.content).toContain('уже актуален');
  });

  it(`не даёт сделать больше ${MAX_RUN_COMMITS} коммитов за запуск`, async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const commits = Array.from({ length: MAX_RUN_COMMITS + 1 }, (_, index) => ({
      type: 'tool_calls',
      toolCalls: [{ id: `c${index}`, name: 'git_commit', args: { message: `коммит ${index}` } }],
    }));
    const requests = mockChat([...commits, { type: 'text', content: 'Готово.' }]);

    await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'закоммить',
      onChunk: () => {},
    });

    const lastCommit = requests[requests.length - 1].history
      .filter((message) => message.role === 'tool')
      .find((message) => message.tool_call_id === `c${MAX_RUN_COMMITS}`);
    expect(lastCommit?.content).toContain('достаточно');
  });

  it('пустой tool-ответ не оставляет пользователя без текста', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      { type: 'tool_calls', toolCalls: [] },
      { type: 'text', content: 'Ничего не потребовалось.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'проверь',
      onChunk: () => {},
    });

    expect(result.text).toBe('Ничего не потребовалось.');
    expect(requests).toHaveLength(2);
    expect(requests[1].final).toBe(true);
    const last = requests[1].history[requests[1].history.length - 1];
    expect(last.content).toContain('Ответь текстом');
  });
});

describe('автономный режим', () => {
  const steps = [
    {
      id: 'step-1',
      seq: 1,
      total: 2,
      title: 'Прочитать App',
      instruction: 'Открой src/App.tsx',
      type: 'read' as const,
      substeps: ['Прочитай src/App.tsx'],
    },
    {
      id: 'step-2',
      seq: 2,
      total: 2,
      title: 'Поправить App',
      instruction: 'Замени 0 на 1',
      type: 'refactor' as const,
      substeps: ['Создай src/New.tsx', 'Проверь сборку'],
    },
  ];

  it('проходит все шаги плана за один запуск без запроса «продолжить»', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'r1', name: 'read_file', args: { path: 'src/App.tsx' } }],
      },
      { type: 'text', content: 'Шаг 1 готов.' },
      {
        type: 'tool_calls',
        toolCalls: [
          {
            id: 'r2',
            name: 'create_file',
            args: { path: 'src/New.tsx', content: 'export const value = 1;' },
          },
        ],
      },
      { type: 'text', content: 'Шаг 2 готов.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'почини приложение',
      onChunk: () => {},
      autonomous: true,
      planSteps: steps,
    });

    expect(requests).toHaveLength(4);
    expect(requests[0].autonomous).toBe(true);
    expect(requests[1].autonomous).toBe(true);
    expect(requests[0].history[1].content).toContain('Ты в автономном режиме');
    expect(requests[0].history[0]).toEqual({ role: 'system', content: PAYLOAD.cachePrefix });

    const firstUser = requests[0].history.find((message) => message.role === 'user');
    expect(firstUser?.content).toContain('Прочитать App');
    expect(firstUser?.content).toContain('Поправить App');
    expect(firstUser?.content).toContain('Сначала прочитай файлы, нужные для общего плана');
    expect(firstUser?.content).toContain('Микро-план: 1) Прочитай src/App.tsx');

    const secondUser = requests[2].history.filter((message) => message.role === 'user').at(-1);
    expect(secondUser?.content).toContain('Продолжай автономно');
    expect(secondUser?.content).toContain('шаг 2 из 2');
    expect(secondUser?.content).toContain('Поправить App');
    expect(secondUser?.content).toContain('Микро-план шага');
    expect(secondUser?.content).toContain('Создай src/New.tsx');
    expect(store['src/New.tsx']).toBe('export const value = 1;');

    expect(result.text).toBe('Шаг 1 готов.\n\nШаг 2 готов.');
    expect(result.completedPlanSteps).toEqual([
      { id: 'step-1', result: 'Шаг 1 готов.' },
      { id: 'step-2', result: 'Шаг 2 готов.' },
    ]);
  });

  it('отмечает выполненный шаг плана сразу, не дожидаясь конца прогона', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    mockChat([
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'r1', name: 'read_file', args: { path: 'src/App.tsx' } }],
      },
      { type: 'text', content: 'Шаг 1 готов.' },
      {
        type: 'tool_calls',
        toolCalls: [
          {
            id: 'r2',
            name: 'create_file',
            args: { path: 'src/New.tsx', content: 'export const value = 1;' },
          },
        ],
      },
      { type: 'text', content: 'Шаг 2 готов.' },
    ]);

    const events: AgentToolEvent[] = [];
    await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'почини приложение',
      onChunk: () => {},
      onTool: (event) => events.push(event),
      autonomous: true,
      planSteps: steps,
    });

    const done = events.filter((event) => event.name === PLAN_STEP_DONE_EVENT);
    expect(done.map((event) => event.args?.stepId)).toEqual(['step-1', 'step-2']);
    expect(done[0].detail).toContain('шаг 1 из 2 выполнен');
  });

  it('не закрывает шаг, если модель описала план текстом без инструментов', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      {
        type: 'text',
        content: 'План:\n1. Прочитать src/App.tsx\n2. Исправить обработчик',
      },
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'r1', name: 'read_file', args: { path: 'src/App.tsx' } }],
      },
      { type: 'text', content: 'Прочитал.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'почини приложение',
      onChunk: () => {},
      autonomous: true,
      planSteps: [
        {
          id: 'step-1',
          seq: 1,
          total: 1,
          title: 'Прочитать App',
          instruction: 'Открой src/App.tsx',
          substeps: ['Прочитай src/App.tsx'],
        },
      ],
    });

    expect(requests).toHaveLength(3);
    const reminder = requests[1].history.filter((message) => message.role === 'user').at(-1);
    expect(reminder?.content).toContain('не вызвал ни одного инструмента');
    expect(reminder?.content).toContain('Не отвечай текстом о том, что собираешься сделать');
    expect(reminder?.content).toContain('Прочитай src/App.tsx');
    expect(result.completedPlanSteps).toEqual([{ id: 'step-1', result: 'Прочитал.' }]);
    expect(result.incompleteStep).toBeUndefined();
  });

  it('после чтения файлов для общего плана требует правку, а не закрывает этап текстом', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'r1', name: 'read_file', args: { path: 'src/App.tsx' } }],
      },
      { type: 'text', content: 'Файлы прочитаны, теперь исправлю.' },
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'c1', name: 'create_file', args: { path: 'src/New.tsx', content: 'export const value = 1;' } }],
      },
      { type: 'text', content: 'Готово.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'исправь приложение',
      onChunk: () => {},
      autonomous: true,
      planSteps: [
        {
          id: 'step-1',
          seq: 1,
          total: 1,
          title: 'Исправить App',
          instruction: 'Создай src/New.tsx.',
          type: 'refactor',
          substeps: ['Прочитай src/App.tsx', 'Создай src/New.tsx'],
        },
      ],
    });

    expect(requests).toHaveLength(4);
    const reminder = requests[2].history.filter((message) => message.role === 'user').at(-1);
    expect(reminder?.content).toContain('Ты прочитал файлы, но ещё ничего не изменил');
    expect(reminder?.content).toContain('create_file');
    expect(store['src/New.tsx']).toBe('export const value = 1;');
    expect(result.completedPlanSteps).toEqual([{ id: 'step-1', result: 'Готово.' }]);
    expect(result.incompleteStep).toBeUndefined();
  });

  it('после напоминания всё ещё текст — честная ошибка и шаг не закрыт', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      { type: 'text', content: 'План: сначала прочитаю файл, потом исправлю.' },
      { type: 'text', content: 'Сейчас создам файл и всё исправлю.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'почини приложение',
      onChunk: () => {},
      autonomous: true,
      planSteps: [{ id: 'step-1', seq: 1, total: 1, title: 'Исправить', instruction: 'Исправь App.' }],
    });

    expect(requests).toHaveLength(2);
    expect(result.incompleteStep).toBe(true);
    expect(result.completedPlanSteps).toBeUndefined();
    expect(result.text).toContain('Сначала сделай, потом думай');
    expect(result.text).toContain('не удалось перейти к действию');
  });

  it('в одном раунде выполняет несколько tool_calls и не тратит лишний запрос', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код', 'src/main.ts': 'entry' });
    const requests = mockChat([
      {
        type: 'tool_calls',
        toolCalls: [
          { id: 'r1', name: 'read_file', args: { path: 'src/App.tsx' } },
          { id: 'r2', name: 'read_file', args: { path: 'src/main.ts' } },
        ],
      },
      { type: 'text', content: 'Оба файла прочитаны.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'изучи файлы',
      onChunk: () => {},
      autonomous: true,
    });

    expect(requests).toHaveLength(2);
    expect(requests[0].autonomous).toBe(true);
    const toolResults = requests[1].history.filter((message) => message.role === 'tool');
    expect(toolResults).toHaveLength(2);
    expect(toolResults.map((message) => message.content)).toEqual([store['src/App.tsx'], store['src/main.ts']]);
    expect(result.text).toBe('Оба файла прочитаны.');
  });

  it('в автономном режиме нет лимита раундов инструментов', async () => {
    const files = Object.fromEntries(
      Array.from({ length: 35 }, (_, index) => [`src/File${index}.tsx`, `код ${index}`]),
    );
    const { engine } = createEngine(files);
    const toolRounds = Array.from({ length: 35 }, (_, index) => ({
      type: 'tool_calls',
      toolCalls: [{ id: `r${index}`, name: 'read_file', args: { path: `src/File${index}.tsx` } }],
    }));
    const requests = mockChat([...toolRounds, { type: 'text', content: 'Готово.' }]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'долгая работа',
      onChunk: () => {},
      autonomous: true,
    });

    expect(requests).toHaveLength(36);
    expect(result.text).toBe('Готово.');
  });

  it('обрывает рассуждение сверх лимита и требует «сначала сделай, потом думай»', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      {
        type: 'text',
        content: '',
        reasoning: 'x'.repeat(MAX_REASONING_CHARS + 1),
      },
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'r1', name: 'read_file', args: { path: 'src/App.tsx' } }],
      },
      { type: 'text', content: 'Прочитал.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'почини приложение',
      onChunk: () => {},
      autonomous: true,
      planSteps: [{ id: 'step-1', seq: 1, total: 1, title: 'Прочитать App', instruction: 'Открой src/App.tsx' }],
    });

    expect(requests).toHaveLength(3);
    const reminder = requests[1].history.filter((message) => message.role === 'user').at(-1);
    expect(reminder?.content).toContain('Сначала сделай, потом думай');
    expect(reminder?.content).toContain('рассуждение превысило лимит');
    expect(result.completedPlanSteps).toEqual([{ id: 'step-1', result: 'Прочитал.' }]);
  });

  it('после лимита рассуждений и повторного текста возвращает ошибку без закрытия шага', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    mockChat([
      { type: 'text', content: '', reasoning: 'x'.repeat(MAX_REASONING_CHARS + 1) },
      { type: 'text', content: 'План: сейчас всё сделаю.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'почини приложение',
      onChunk: () => {},
      autonomous: true,
      planSteps: [{ id: 'step-1', seq: 1, total: 1, title: 'Исправить', instruction: 'Исправь App.' }],
    });

    expect(result.incompleteStep).toBe(true);
    expect(result.text).toContain('Сначала сделай, потом думай');
  });

  it('учебный контур игнорирует автономный режим даже с флагом клиента', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([{ type: 'text', content: 'Объясняю.' }]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'что тут?',
      onChunk: () => {},
      contour: 'learn_with_teacher',
      autonomous: true,
      planSteps: steps,
    });

    expect(requests).toHaveLength(1);
    expect(requests[0].autonomous).toBeUndefined();
    expect(requests[0].history[1].content).not.toContain('Ты в автономном режиме');
    expect(result.completedPlanSteps).toBeUndefined();
    expect(result.text).toBe('Объясняю.');
  });
});

describe('валидация инструментов и закрытие шага', () => {
  it('не исполняет create_file без path и не закрывает шаг текстом после ошибки', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'c1', name: 'create_file', args: {} }],
      },
      { type: 'text', content: 'Готово.' },
      {
        type: 'tool_calls',
        toolCalls: [
          {
            id: 'c2',
            name: 'create_file',
            args: { path: 'src/New.tsx', content: 'export const value = 1;' },
          },
        ],
      },
      { type: 'text', content: 'Готово.' },
    ]);
    const tools: AgentToolEvent[] = [];

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'создай файл',
      onChunk: () => {},
      onTool: (event) => tools.push(event),
      planStep: {
        seq: 1,
        total: 1,
        title: 'Создать файл',
        instruction: 'Создай src/New.tsx.',
        substeps: ['Создай src/New.tsx'],
      },
    });

    expect(requests).toHaveLength(4);
    const firstTool = requests[1].history.find(
      (message) => message.role === 'tool' && message.tool_call_id === 'c1',
    );
    expect(firstTool?.content).toContain('Ты вызвал create_file без path. Укажи path первым аргументом');
    expect(tools[0].args).toEqual({});
    const reminder = requests[2].history.filter((message) => message.role === 'user').at(-1);
    expect(reminder?.content).toContain('Последний вызов инструмента завершился ошибкой');
    expect(store['src/New.tsx']).toBe('export const value = 1;');
    expect(result.incompleteStep).toBeUndefined();
    expect(result.text).toBe('Готово.');
  });

  it('не создаёт placeholder и после повтора текста возвращает неполный шаг', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      {
        type: 'tool_calls',
        toolCalls: [
          { id: 'c1', name: 'create_file', args: { path: 'src/Home.tsx', content: 'placeholder' } },
        ],
      },
      { type: 'text', content: 'Готово.' },
      { type: 'text', content: 'Задача выполнена.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'создай Home',
      onChunk: () => {},
      planStep: {
        seq: 1,
        total: 1,
        title: 'Создать Home',
        instruction: 'Создай src/Home.tsx.',
        type: 'refactor',
      },
    });

    expect(requests).toHaveLength(3);
    expect('src/Home.tsx' in store).toBe(false);
    const toolResult = requests[1].history.find(
      (message) => message.role === 'tool' && message.tool_call_id === 'c1',
    );
    expect(toolResult?.content).toContain('заглушку');
    expect(result.incompleteStep).toBe(true);
    expect(result.text).toContain('завершился ошибкой');
    expect(result.text).not.toContain('Задача выполнена');
  });

  it('не исполняет вызов с неполным JSON и передаёт rawArgs в событие', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      {
        type: 'tool_calls',
        toolCalls: [
          {
            id: 'c1',
            name: 'create_file',
            args: {},
            rawArgs: '{"path":"src/New.tsx","content":"export const',
            argumentError: 'JSON неполный: нет открывающей или закрывающей скобки',
          },
        ],
      },
      {
        type: 'tool_calls',
        toolCalls: [
          {
            id: 'c2',
            name: 'create_file',
            args: { path: 'src/New.tsx', content: 'export const value = 1;' },
          },
        ],
      },
      { type: 'text', content: 'Готово.' },
    ]);
    const tools: AgentToolEvent[] = [];

    await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'создай файл',
      onChunk: () => {},
      onTool: (event) => tools.push(event),
    });

    expect(requests).toHaveLength(3);
    const firstTool = requests[1].history.find(
      (message) => message.role === 'tool' && message.tool_call_id === 'c1',
    );
    expect(firstTool?.content).toContain('неполным или невалидным JSON');
    expect(tools[0].rawArgs).toBe('{"path":"src/New.tsx","content":"export const');
    expect(store['src/New.tsx']).toBe('export const value = 1;');
  });

  it('повторный cat меняет тактику: подсказывает read_file с offset и не отдаёт файл снова', async () => {
    const { engine } = createEngine({ 'src/Big.tsx': 'код' });
    const cat = { name: 'run_terminal_command', args: { command: 'cat src/Big.tsx' } };
    const requests = mockChat([
      { type: 'tool_calls', toolCalls: [{ id: 'c1', ...cat }] },
      { type: 'tool_calls', toolCalls: [{ id: 'c2', ...cat }] },
      {
        type: 'tool_calls',
        toolCalls: [
          { id: 'c3', name: 'create_file', args: { path: 'src/New.tsx', content: 'export const value = 1;' } },
        ],
      },
      { type: 'text', content: 'Готово.' },
    ]);
    const tools: AgentToolEvent[] = [];

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'посмотри Big',
      onChunk: () => {},
      onTool: (event) => tools.push(event),
    });

    const blocked = requests[2].history.find(
      (message) => message.role === 'tool' && message.tool_call_id === 'c2',
    );
    expect(blocked?.content).toContain('Не повторяй cat');
    expect(blocked?.content).toContain('read_file');
    expect(blocked?.content).toContain('search_code');
    // Recovery-сообщение тоже подсказывает смену тактики, а не только «стоп».
    expect(requests[2].history.at(-1)?.content).toContain('не повторяй cat');
    expect(tools.some((event) => event.name === 'loop_detected')).toBe(true);
    expect(result.text).toBe('Готово.');
  });

  it('блокирует повтор одинаковой последовательности вызовов и даёт recovery', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });
    const createCall = {
      id: 'c1',
      name: 'create_file',
      args: { path: 'src/New.tsx', content: 'export const value = 1;' },
    };
    const requests = mockChat([
      { type: 'tool_calls', toolCalls: [createCall] },
      { type: 'tool_calls', toolCalls: [{ ...createCall, id: 'c2' }] },
      {
        type: 'tool_calls',
        toolCalls: [
          {
            id: 'c3',
            name: 'create_file',
            args: { path: 'src/Other.tsx', content: 'export const other = 2;' },
          },
        ],
      },
      { type: 'text', content: 'Готово.' },
    ]);
    const tools: AgentToolEvent[] = [];

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'создай файлы',
      onChunk: () => {},
      onTool: (event) => tools.push(event),
    });

    expect(requests).toHaveLength(4);
    const blocked = requests[2].history.find(
      (message) => message.role === 'tool' && message.tool_call_id === 'c2',
    );
    expect(blocked?.content).toContain('tool_call_loop');
    expect(requests[2].history.at(-1)?.content).toContain('повторяешь одинаковую последовательность');
    expect(tools.some((event) => event.name === 'loop_detected')).toBe(true);
    expect(store['src/New.tsx']).toBe('export const value = 1;');
    expect(store['src/Other.tsx']).toBe('export const other = 2;');
    expect(result.text).toBe('Готово.');
  });

  it('создаёт новый файл больше 10 000 символов одним вызовом create_file', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });
    const content = `export const big = 1;\n${'// строка\n'.repeat(1_500)}`;
    expect(content.length).toBeGreaterThan(MAX_FILE_CHUNK_CHARS);

    const requests = mockChat([
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'big-1', name: 'create_file', args: { path: 'src/Big.tsx', content } }],
      },
      { type: 'text', content: 'Готово.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'создай Big',
      onChunk: () => {},
    });

    expect(requests).toHaveLength(2);
    expect(store['src/Big.tsx']).toBe(content);
    const tool = requests[1].history.find(
      (message) => message.role === 'tool' && message.tool_call_id === 'big-1',
    );
    expect(tool?.content).toContain('создан');
    expect(result.text).toBe('Готово.');
  });

  it('отклоняет слишком большой create_file с overwrite: true и просит собрать файл частями', async () => {
    const { engine, store } = createEngine({ 'src/Big.tsx': 'старый код' });
    const requests = mockChat([
      {
        type: 'tool_calls',
        toolCalls: [
          {
            id: 'big-1',
            name: 'create_file',
            args: {
              path: 'src/Big.tsx',
              content: 'a'.repeat(MAX_FILE_CHUNK_CHARS + 1),
              overwrite: true,
            },
          },
        ],
      },
      {
        type: 'tool_calls',
        toolCalls: [
          {
            id: 'part-1',
            name: 'append_file',
            args: { path: 'src/Big.tsx', content: '\nexport const part2 = 2;\n' },
          },
        ],
      },
      { type: 'text', content: 'Готово.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'замени Big',
      onChunk: () => {},
    });

    expect(requests).toHaveLength(3);
    expect(store['src/Big.tsx']).toBe('старый код\nexport const part2 = 2;\n');
    const firstTool = requests[1].history.find(
      (message) => message.role === 'tool' && message.tool_call_id === 'big-1',
    );
    expect(firstTool?.content).toContain('Файл слишком большой для одного вызова');
    expect(firstTool?.content).toContain('append_file');
    expect(result.text).toBe('Готово.');
  });

  it('после обрыва по лимиту просит разбить вызов, а со второго обрыва останавливает шаг', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      { type: 'text', content: '', truncated: true },
      { type: 'text', content: '', truncated: true },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'создай большой файл',
      onChunk: () => {},
    });

    expect(requests).toHaveLength(2);
    const reminder = requests[1].history.filter((message) => message.role === 'user').at(-1);
    expect(reminder?.content).toContain('Твой вызов слишком большой');
    expect(reminder?.content).toContain('Разбей на части');
    expect(result.incompleteStep).toBe(true);
    expect(result.text).toContain('Разбей на части');
  });

  it('не даёт бесконечно повторять слишком большой вызов после ошибки валидатора', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });
    const oversized = {
      id: 'big-1',
      name: 'create_file',
      args: {
        path: 'src/App.tsx',
        content: 'a'.repeat(MAX_FILE_CHUNK_CHARS + 1),
        overwrite: true,
      },
    };
    const requests = mockChat([
      { type: 'tool_calls', toolCalls: [oversized] },
      { type: 'tool_calls', toolCalls: [{ ...oversized, id: 'big-2' }] },
      {
        type: 'tool_calls',
        toolCalls: [
          {
            id: 'part-1',
            name: 'create_file',
            args: { path: 'src/Big.tsx', content: 'export const part1 = 1;\n' },
          },
          {
            id: 'part-2',
            name: 'append_file',
            args: { path: 'src/Big.tsx', content: 'export const part2 = 2;\n' },
          },
        ],
      },
      { type: 'text', content: 'Готово.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'создай Big',
      onChunk: () => {},
    });

    expect(requests).toHaveLength(4);
    const blocked = requests[2].history.find(
      (message) => message.role === 'tool' && message.tool_call_id === 'big-2',
    );
    expect(blocked?.content).toContain('Твой вызов слишком большой');
    expect(requests[2].history.at(-1)?.content).toContain('Разбей на части');
    expect(store['src/Big.tsx']).toBe('export const part1 = 1;\nexport const part2 = 2;\n');
    expect(result.text).toBe('Готово.');
  });

  it('передаёт reasoning_content assistant-сообщения в следующий раунд', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      {
        type: 'tool_calls',
        reasoning: 'сначала прочитаю App',
        toolCalls: [{ id: 'r1', name: 'read_file', args: { path: 'src/App.tsx' } }],
      },
      { type: 'text', content: 'Прочитал.', reasoning: 'итог готов' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'прочитай App',
      onChunk: () => {},
    });

    const assistantCall = requests[1].history.find(
      (message) => message.role === 'assistant' && message.tool_calls?.length,
    );
    expect(assistantCall?.reasoning_content).toBe('сначала прочитаю App');
    expect(result.reasoning).toContain('сначала прочитаю App');
  });

  it('бесконечное повторное чтение одного файла останавливает шаг', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'большой код App' });
    const read = (id: string) => ({
      type: 'tool_calls',
      toolCalls: [{ id, name: 'read_file', args: { path: 'src/App.tsx' } }],
    });
    const requests = mockChat([
      read('r1'),
      read('r2'),
      read('r3'),
      read('r4'),
      read('r5'),
      read('r6'),
      { type: 'text', content: 'не должно дойти' },
    ]);
    const tools: AgentToolEvent[] = [];

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'посмотри App',
      onChunk: () => {},
      onTool: (event) => tools.push(event),
    });

    // Первый повтор — подсказка, дальше это петля чтения: recovery, а после
    // лимита — честная остановка шага без новых платных раундов.
    expect(requests).toHaveLength(6);
    expect(tools.filter((event) => event.name === 'loop_detected').length).toBeGreaterThan(0);
    expect(result.incompleteStep).toBe(true);
    expect(result.text).toContain('loop_detected');
  });

  it('loop_detected с tool_calls не исполняет вызов и просит сделать следующий шаг', async () => {
    const { engine, store } = createEngine({ 'src/App.tsx': 'код' });
    const requests: ChatRequestBody[] = [];
    let call = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        requests.push(JSON.parse(String(init?.body)) as ChatRequestBody);
        call += 1;
        if (call === 1) {
          const body = [
            'event: loop_detected',
            'data: {"kind":"thinking_loop","message":"Ты повторяешь одну и ту же мысль"}',
            '',
            'event: tool_calls',
            `data: ${JSON.stringify({
              toolCalls: [{ id: 't1', name: 'delete_file', args: { path: 'src/App.tsx' } }],
            })}`,
            '',
            'event: done',
            'data: {"aborted":false,"loopDetected":"thinking_loop"}',
            '',
            '',
          ].join('\n');
          return new Response(body, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }

        return new Response(JSON.stringify({ type: 'text', content: 'Готово.' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'почини',
      onChunk: () => {},
    });

    expect(requests).toHaveLength(2);
    expect(requests[1].history.at(-1)?.content).toContain('одну и ту же мысль');
    // Вызов зацикленного раунда не исполнен: файл на месте.
    expect(store['src/App.tsx']).toBe('код');
    expect(result.text).toBe('Готово.');
  });

  it('понимает SSE loop_detected и просит сделать следующий шаг', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests: ChatRequestBody[] = [];
    let call = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        requests.push(JSON.parse(String(init?.body)) as ChatRequestBody);
        call += 1;
        if (call === 1) {
          const body = [
            'event: loop_detected',
            'data: {"kind":"output_loop","message":"Ответ зациклился"}',
            '',
            'event: done',
            'data: {"aborted":false,"loopDetected":"output_loop"}',
            '',
            '',
          ].join('\n');
          return new Response(body, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }

        return new Response(JSON.stringify({ type: 'text', content: 'Готово.' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'почини',
      onChunk: () => {},
    });

    expect(requests).toHaveLength(2);
    const recovery = requests[1].history.at(-1);
    expect(recovery?.content).toContain('зациклился');
    expect(result.text).toBe('Готово.');
  });

  it('возвращает произведённые сообщения хода, чтобы следующий запрос помнил файлы', async () => {
    const { engine, store } = createEngine({});
    mockChat([
      {
        type: 'tool_calls',
        toolCalls: [
          {
            id: 'c1',
            name: 'create_file',
            args: { path: 'src/Notes.tsx', content: 'export const Notes = () => <div>ok</div>;' },
          },
        ],
      },
      { type: 'text', content: 'Файл создан.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'создай Notes',
      onChunk: () => {},
    });

    expect(store['src/Notes.tsx']).toContain('Notes');
    expect(result.produced?.map((message) => message.role)).toEqual(['assistant', 'tool', 'assistant']);
    expect(result.produced?.[0].tool_calls?.[0].id).toBe('c1');
    expect(result.produced?.[1].tool_call_id).toBe('c1');
    expect(result.produced?.[1].content).toContain('Успех: файл src/Notes.tsx создан');
    expect(result.produced?.[2].content).toBe('Файл создан.');
    // Служебных напоминаний в память хода не кладём.
    expect(result.produced?.some((message) => message.role === 'system')).toBe(false);
  });
});

describe('шаг правда выполнен', () => {
  it('не закрывает шаг публикации, если github_push так и не вызван', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      {
        type: 'tool_calls',
        toolCalls: [{ id: 'r1', name: 'read_file', args: { path: 'src/App.tsx' } }],
      },
      { type: 'text', content: 'Готово: репозиторий создан, код отправлен.' },
      { type: 'text', content: 'Готово: всё выложено.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'выложи бота в репозиторий',
      onChunk: () => {},
      autonomous: true,
      planSteps: [
        {
          id: 'step-1',
          seq: 1,
          total: 1,
          title: 'Опубликовать бота',
          instruction: 'Репозиторий и push в GitHub.',
          type: 'read',
          substeps: ['github_create_repo', 'github_push'],
        },
      ],
    });

    expect(requests).toHaveLength(3);
    const reminder = requests[2].history.filter((message) => message.role === 'user').at(-1);
    expect(reminder?.content).toContain('github_create_repo');
    expect(reminder?.content).toContain('github_push');
    expect(reminder?.content).toContain('не выполнил действие шага');
    expect(result.incompleteStep).toBe(true);
    expect(result.completedPlanSteps).toBeUndefined();
    expect(result.text).toContain('github_push');
  });

  it('после настоящих github_create_repo и github_push шаг закрывается', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const modelReplies: unknown[] = [
      {
        type: 'tool_calls',
        toolCalls: [
          { id: 'g1', name: 'github_create_repo', args: { name: 'demo-bot' } },
          { id: 'g2', name: 'github_push', args: { repo: 'me/demo-bot' } },
        ],
      },
      { type: 'text', content: 'Репозиторий создан, код отправлен.' },
    ];
    const json = (payload: unknown) =>
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        // Сеть GitHub — наша же: роуты отвечают JSON, как в браузере.
        if (url.endsWith('/api/github/repos')) {
          return json({
            fullName: 'me/demo-bot',
            url: 'https://github.com/me/demo-bot',
            defaultBranch: 'main',
            private: true,
          });
        }
        if (url.endsWith('/api/github/push')) {
          return json({
            branch: 'main',
            files: 1,
            created: false,
            commitUrl: 'https://github.com/me/demo-bot/commit/abc',
          });
        }

        const next = modelReplies.shift();
        if (!next) throw new Error('лишний запрос к модели');
        return json(next);
      }),
    );

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'выложи бота в репозиторий',
      onChunk: () => {},
      autonomous: true,
      planSteps: [
        {
          id: 'step-1',
          seq: 1,
          total: 1,
          title: 'Опубликовать бота',
          instruction: 'Репозиторий и push в GitHub.',
          type: 'read',
          substeps: ['github_create_repo', 'github_push'],
        },
      ],
    });

    expect(result.incompleteStep).toBeUndefined();
    expect(result.completedPlanSteps).toEqual([
      { id: 'step-1', result: 'Репозиторий создан, код отправлен.' },
    ]);
  });

  it('не закрывает шаг, если названный create_file заменён разговором', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests = mockChat([
      { type: 'text', content: 'Файл src/New.tsx создан.' },
      { type: 'text', content: 'Готово, файл на месте.' },
    ]);

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'создай New.tsx',
      onChunk: () => {},
      autonomous: true,
      planSteps: [
        {
          id: 'step-1',
          seq: 1,
          total: 1,
          title: 'Новый файл',
          instruction: 'Создай src/New.tsx.',
          type: 'read',
          substeps: ['create_file src/New.tsx'],
        },
      ],
    });

    expect(requests).toHaveLength(2);
    const reminder = requests[1].history.filter((message) => message.role === 'user').at(-1);
    expect(reminder?.content).toContain('create_file');
    expect(result.incompleteStep).toBe(true);
  });
});

describe('обрыв SSE-потока', () => {
  it('просит продолжить вместо закрытия шага', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests: ChatRequestBody[] = [];
    let call = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        requests.push(JSON.parse(String(init?.body)) as ChatRequestBody);
        call += 1;

        if (call === 1) {
          // Поток оборвался: события `done` не пришло.
          const body = ['event: message', 'data: {"text":"Начал делать"}', '', ''].join('\n');
          return new Response(body, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }

        return new Response(JSON.stringify({ type: 'text', content: 'Готово.' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'сделай',
      onChunk: () => {},
    });

    expect(requests).toHaveLength(2);
    const recovery = requests[1].history.filter((message) => message.role === 'user').at(-1);
    expect(recovery?.content).toContain('Поток ответа оборвался');
    expect(recovery?.content).toContain('Не пиши «готово»');
    expect(result.text).toBe('Готово.');
    expect(result.incompleteStep).toBeUndefined();
  });

  it('второй обрыв подряд — честная ошибка без закрытия шага', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const requests: ChatRequestBody[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        requests.push(JSON.parse(String(init?.body)) as ChatRequestBody);
        const body = ['event: message', 'data: {"text":"Начал"}', '', ''].join('\n');
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }),
    );

    const result = await runAgent({
      engine,
      payload: PAYLOAD,
      userMessage: 'сделай',
      onChunk: () => {},
      autonomous: true,
      planSteps: [
        { id: 'step-1', seq: 1, total: 1, title: 'Сделать', instruction: 'Поправь App.' },
      ],
    });

    expect(requests).toHaveLength(2);
    expect(result.incompleteStep).toBe(true);
    expect(result.completedPlanSteps).toBeUndefined();
    expect(result.text).toContain('Поток ответа оборвался — шаг не выполнен');
  });
});

