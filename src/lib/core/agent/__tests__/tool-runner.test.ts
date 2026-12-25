import { describe, expect, it, vi } from 'vitest';

import type { CodeSageEngine } from '../../../ide/engine';
import { getProfile } from '../../profiles';
import type { AgentMessage } from '../history';
import { StepState } from '../step-state';
import { executeToolBatch, type ToolBatchOptions } from '../tool-runner';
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
});
