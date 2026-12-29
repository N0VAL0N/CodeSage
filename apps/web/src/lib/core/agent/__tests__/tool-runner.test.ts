import { describe, expect, it, vi } from 'vitest';

import type { CodeSageEngine } from '../../../ide/engine';
import { FILE_PAGE_CHARS } from '../../../ide/file-page';
import { getProfile } from '../../profiles';
import { MAX_FILE_READS_PER_PATH } from '../loop-guard';
import type { AgentMessage } from '../history';
import { StepState } from '../step-state';
import {
  executeToolBatch,
  isParallelSafeToolCall,
  type ToolBatchOptions,
} from '../tool-runner';
import type { AgentToolEvent } from '../tool-events';

function createEngine(files: Record<string, string>): {
  engine: CodeSageEngine;
  store: Record<string, string>;
} {
  const store = { ...files };
  const engine = {
    readFileSync: (path: string) => (path in store ? store[path] : null),
    readFile: async (path: string) => store[path] ?? null,
    writeFile: async (path: string, content: string) => {
      store[path] = content;
      return { exitCode: 0, output: '' };
    },
    deleteFile: async (path: string) => {
      delete store[path];
      return { exitCode: 0, output: '' };
    },
    runCommand: async () => ({ exitCode: 0, output: '' }),
  };
  return { engine: engine as unknown as CodeSageEngine, store };
}

function batch(overrides: Partial<ToolBatchOptions> & Pick<ToolBatchOptions, 'engine'>): ToolBatchOptions {
  return {
    profile: getProfile('dev_solo'),
    state: new StepState(),
    readPaths: new Set<string>(),
    readCounts: new Map<string, number>(),
    messages: [] as AgentMessage[],
    toolCalls: [],
    sequenceRepeated: false,
    onChunk: () => {},
    announceLoop: () => {},
    ...overrides,
  };
}

describe('executeToolBatch', () => {
  it('дописывает файл, очищает readPaths и отмечает продуктивную мутацию', async () => {
    const { engine, store } = createEngine({ 'src/Big.tsx': 'export const a = 1;\n' });
    const state = new StepState();
    const readPaths = new Set(['src/Big.tsx']);
    const messages: AgentMessage[] = [];

    const outcome = await executeToolBatch(
      batch({
        engine,
        state,
        readPaths,
        messages,
        toolCalls: [
          { id: 'c1', name: 'append_file', args: { path: 'src/Big.tsx', content: 'export const b = 2;\n' } },
        ],
      }),
    );

    expect(outcome.loopBlocked).toBe(false);
    expect(store['src/Big.tsx']).toBe('export const a = 1;\nexport const b = 2;\n');
    expect(state.hasProductiveAction).toBe(true);
    expect(state.mutationCount).toBe(1);
    expect(readPaths.has('src/Big.tsx')).toBe(false);
    expect(messages.at(-1)?.role).toBe('tool');
    expect(String(messages.at(-1)?.content)).toContain('дописано');
  });

  it('read_file запоминает путь и счётчик чтений', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'export default function App() {}' });
    const readPaths = new Set<string>();
    const readCounts = new Map<string, number>();

    await executeToolBatch(
      batch({
        engine,
        readPaths,
        readCounts,
        toolCalls: [{ id: 'c1', name: 'read_file', args: { path: 'src/App.tsx' } }],
      }),
    );

    expect(readPaths.has('src/App.tsx')).toBe(true);
    expect(readCounts.get('src/App.tsx')).toBe(1);
  });

  it('отмена во время подтверждения возвращает stopped и не пишет в историю', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const controller = new AbortController();
    const messages: AgentMessage[] = [];

    const outcome = await executeToolBatch(
      batch({
        engine,
        messages,
        signal: controller.signal,
        approveTool: async () => {
          controller.abort();
          return true;
        },
        toolCalls: [{ id: 'c1', name: 'read_file', args: { path: 'src/App.tsx' } }],
      }),
    );

    expect(outcome.stopped).toBe(true);
    expect(messages).toEqual([]);
  });

  it('повтор последовательности блокирует действие и просит recovery', async () => {
    const { engine, store } = createEngine({ 'src/Old.tsx': 'старый код' });
    const events: AgentToolEvent[] = [];
    const state = new StepState();

    const outcome = await executeToolBatch(
      batch({
        engine,
        state,
        sequenceRepeated: true,
        onTool: (event) => events.push(event),
        announceLoop: (kind, detail) =>
          events.push({ kind: 'tool', name: `loop:${kind}`, detail: detail ?? '' }),
        toolCalls: [{ id: 'c1', name: 'delete_file', args: { path: 'src/Old.tsx' } }],
      }),
    );

    expect(outcome.loopBlocked).toBe(true);
    expect(store['src/Old.tsx']).toBe('старый код');
    expect(events.some((event) => event.name === 'loop:tool_call_loop')).toBe(true);
  });

  it('читающие вызовы и browser_snapshot выполняются параллельно', async () => {
    let active = 0;
    let maxActive = 0;
    const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    const engine = {
      readFile: async (path: string) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await delay(15);
        active -= 1;
        return `код ${path}`;
      },
      domSnapshot: async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await delay(15);
        active -= 1;
        return 'viewport: 1280×800\n[1] main';
      },
    } as unknown as CodeSageEngine;
    const messages: AgentMessage[] = [];

    const outcome = await executeToolBatch(
      batch({
        engine,
        messages,
        toolCalls: [
          { id: 'c1', name: 'read_file', args: { path: 'src/App.tsx' } },
          { id: 'c2', name: 'browser_snapshot', args: {} },
        ],
      }),
    );

    expect(outcome.stopped).toBe(false);
    expect(maxActive).toBe(2);
    expect(messages.map((message) => message.tool_call_id)).toEqual(['c1', 'c2']);
  });

  it('git_status и git_commit в одном батче идут по порядку', async () => {
    const calls: string[] = [];
    const engine = {
      gitStatus: async () => {
        calls.push('status');
        return { exitCode: 0, output: 'M src/App.tsx' };
      },
      gitCommit: async (message: string) => {
        calls.push(`commit:${message}`);
        return { exitCode: 0, output: 'коммит создан' };
      },
    } as unknown as CodeSageEngine;
    const state = new StepState();
    const messages: AgentMessage[] = [];

    const outcome = await executeToolBatch(
      batch({
        engine,
        state,
        messages,
        toolCalls: [
          { id: 'c1', name: 'git_status', args: {} },
          { id: 'c2', name: 'git_commit', args: { message: 'Готово' } },
        ],
      }),
    );

    expect(outcome.loopBlocked).toBe(false);
    expect(calls).toEqual(['status', 'commit:Готово']);
    expect(state.commitCount).toBe(1);
    expect(messages.map((message) => message.tool_call_id)).toEqual(['c1', 'c2']);
  });

  it('изменяющие вызовы не обгоняют друг друга в одном батче', async () => {
    const { engine, store } = createEngine({});
    const messages: AgentMessage[] = [];

    await executeToolBatch(
      batch({
        engine,
        messages,
        toolCalls: [
          { id: 'c1', name: 'create_file', args: { path: 'src/A.ts', content: 'export const a = 1;\n' } },
          { id: 'c2', name: 'append_file', args: { path: 'src/A.ts', content: 'export const b = 2;\n' } },
        ],
      }),
    );

    expect(store['src/A.ts']).toBe('export const a = 1;\nexport const b = 2;\n');
  });

  it('параллелит только читающие вызовы и проверки', () => {
    expect(isParallelSafeToolCall({ name: 'browser_snapshot', args: {} })).toBe(true);
    expect(
      isParallelSafeToolCall({ name: 'run_terminal_command', args: { command: 'npm run lint' } }),
    ).toBe(true);
    expect(
      isParallelSafeToolCall({ name: 'run_terminal_command', args: { command: 'rm src/A.ts' } }),
    ).toBe(false);
    expect(
      isParallelSafeToolCall({ name: 'create_file', args: { path: 'src/A.ts', content: 'code' } }),
    ).toBe(false);
  });

  it('read_file для неизменённого файла берёт версию из истории, а не платит за чтение снова', async () => {
    const content = 'export default function App() {}';
    const { engine, store } = createEngine({ 'src/App.tsx': content });
    const readFile = vi.spyOn(engine, 'readFile');
    const readPaths = new Set<string>();
    const readCounts = new Map<string, number>();
    // Прошлый запуск (другое сообщение пользователя) уже прочитал этот файл.
    const messages: AgentMessage[] = [
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'old',
            type: 'function',
            function: { name: 'read_file', arguments: JSON.stringify({ path: 'src/App.tsx' }) },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'old', content },
    ];

    await executeToolBatch(
      batch({
        engine,
        readPaths,
        readCounts,
        messages,
        toolCalls: [{ id: 'c1', name: 'read_file', args: { path: 'src/App.tsx' } }],
      }),
    );

    expect(String(messages.at(-1)?.content)).toContain('уже в истории');
    expect(readFile).not.toHaveBeenCalled();
    expect(readPaths.has('src/App.tsx')).toBe(true);
    expect(readCounts.get('src/App.tsx')).toBe(1);

    // Файл изменился — старая версия из истории не актуальна, читаем заново.
    store['src/App.tsx'] = 'новый код';
    await executeToolBatch(
      batch({
        engine,
        readPaths: new Set<string>(),
        readCounts: new Map<string, number>(),
        messages,
        toolCalls: [{ id: 'c2', name: 'read_file', args: { path: 'src/App.tsx' } }],
      }),
    );

    expect(String(messages.at(-1)?.content)).toBe('новый код');
  });

  it('повтор read_file не считается петлёй: работает дедупликация', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const readPaths = new Set(['src/App.tsx']);
    const announceLoop = vi.fn();

    const outcome = await executeToolBatch(
      batch({
        engine,
        readPaths,
        sequenceRepeated: true,
        announceLoop,
        toolCalls: [{ id: 'c1', name: 'read_file', args: { path: 'src/App.tsx' } }],
      }),
    );

    expect(outcome.loopBlocked).toBe(false);
    expect(announceLoop).not.toHaveBeenCalled();
  });

  it('повтор прочитанного фрагмента сверх лимита становится петлёй и будит recovery', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const readPaths = new Set(['src/App.tsx']);
    const state = new StepState();
    const announceLoop = vi.fn();
    const messages: AgentMessage[] = [];

    const read = (id: string) =>
      executeToolBatch(
        batch({
          engine,
          state,
          readPaths,
          messages,
          announceLoop,
          toolCalls: [{ id, name: 'read_file', args: { path: 'src/App.tsx' } }],
        }),
      );

    expect((await read('c1')).loopBlocked).toBe(false);
    expect((await read('c2')).loopBlocked).toBe(false);
    expect((await read('c3')).loopBlocked).toBe(true);
    expect(announceLoop).toHaveBeenCalledWith('tool_call_loop', 'src/App.tsx');
    expect(messages.at(-1)?.content).toContain('tool_call_loop');
  });

  it('потолок чтений файла блокирует вызов как петлю, а не просто отвечает текстом', async () => {
    const { engine } = createEngine({ 'src/App.tsx': 'код' });
    const state = new StepState();
    const announceLoop = vi.fn();
    const messages: AgentMessage[] = [];

    const outcome = await executeToolBatch(
      batch({
        engine,
        state,
        readCounts: new Map([['src/App.tsx', MAX_FILE_READS_PER_PATH]]),
        messages,
        announceLoop,
        toolCalls: [{ id: 'c1', name: 'read_file', args: { path: 'src/App.tsx' } }],
      }),
    );

    // Без loopBlocked раннер не считал recovery и модель читала файл бесконечно.
    expect(outcome.loopBlocked).toBe(true);
    expect(state.lastToolFailed).toBe(true);
    expect(announceLoop).toHaveBeenCalledWith('file_read_ceiling', 'src/App.tsx');
    expect(messages.at(-1)?.content).toContain('file_read_ceiling');
  });

  it('дочитывает большой файл: страница с offset не считается повтором чтения', async () => {
    const content = `${'a'.repeat(FILE_PAGE_CHARS)}${'b'.repeat(100)}`;
    const { engine } = createEngine({ 'src/Big.tsx': content });
    const readPaths = new Set<string>();
    const readCounts = new Map<string, number>();
    const messages: AgentMessage[] = [];

    await executeToolBatch(
      batch({
        engine,
        readPaths,
        readCounts,
        messages,
        toolCalls: [{ id: 'c1', name: 'read_file', args: { path: 'src/Big.tsx' } }],
      }),
    );

    expect(readPaths.has('src/Big.tsx')).toBe(true);
    expect(String(messages.at(-1)?.content)).toContain(`read_file с offset: ${FILE_PAGE_CHARS}`);

    await executeToolBatch(
      batch({
        engine,
        readPaths,
        readCounts,
        messages,
        toolCalls: [
          { id: 'c2', name: 'read_file', args: { path: 'src/Big.tsx', offset: FILE_PAGE_CHARS } },
        ],
      }),
    );

    expect(String(messages.at(-1)?.content)).toContain('b'.repeat(100));
    expect(readPaths.has(`src/Big.tsx#${FILE_PAGE_CHARS}`)).toBe(true);
    expect(readCounts.get('src/Big.tsx')).toBe(2);
  });

  it('повторный cat того же файла не отдаёт текст снова, а требует read_file с offset', async () => {
    const { engine, store } = createEngine({ 'src/Big.tsx': 'код' });
    const catPaths = new Set<string>();
    const messages: AgentMessage[] = [];
    const announceLoop = vi.fn();

    const first = await executeToolBatch(
      batch({
        engine,
        catPaths,
        messages,
        announceLoop,
        toolCalls: [{ id: 'c1', name: 'run_terminal_command', args: { command: 'cat src/Big.tsx' } }],
      }),
    );

    expect(first.loopBlocked).toBe(false);
    expect(catPaths.has('/src/Big.tsx')).toBe(true);
    expect(store['src/Big.tsx']).toBe('код');

    const second = await executeToolBatch(
      batch({
        engine,
        catPaths,
        messages,
        announceLoop,
        toolCalls: [{ id: 'c2', name: 'run_terminal_command', args: { command: 'cat src/Big.tsx' } }],
      }),
    );

    const blocked = String(messages.at(-1)?.content);
    expect(second.loopBlocked).toBe(true);
    expect(blocked).toContain('Не повторяй cat');
    expect(blocked).toContain(`offset: ${FILE_PAGE_CHARS}`);
    expect(blocked).toContain('search_code');
    expect(announceLoop).toHaveBeenCalledWith('tool_call_loop', '/src/Big.tsx');
  });

  it('после правки файла cat снова разрешён: кэш подсказки сбрасывается', async () => {
    const { engine } = createEngine({ 'src/Big.tsx': 'старый код' });
    const catPaths = new Set<string>(['/src/Big.tsx']);
    const messages: AgentMessage[] = [];

    const outcome = await executeToolBatch(
      batch({
        engine,
        catPaths,
        messages,
        toolCalls: [
          { id: 'c1', name: 'append_file', args: { path: 'src/Big.tsx', content: '\\n// ещё' } },
        ],
      }),
    );

    expect(outcome.loopBlocked).toBe(false);
    expect(catPaths.has('/src/Big.tsx')).toBe(false);
  });

  it('запись файла сбрасывает прочитанные страницы этого пути', async () => {
    const { engine } = createEngine({ 'src/Big.tsx': 'код' });
    const readPaths = new Set<string>(['src/Big.tsx', `src/Big.tsx#${FILE_PAGE_CHARS}`]);

    await executeToolBatch(
      batch({
        engine,
        readPaths,
        toolCalls: [{ id: 'c1', name: 'delete_file', args: { path: 'src/Big.tsx' } }],
      }),
    );

    expect(readPaths.has('src/Big.tsx')).toBe(false);
    expect(readPaths.has(`src/Big.tsx#${FILE_PAGE_CHARS}`)).toBe(false);
  });
});
