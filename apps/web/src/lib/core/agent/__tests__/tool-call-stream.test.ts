import { describe, expect, it } from 'vitest';

import { ToolCallAccumulator, isFinalToolCallFinish } from '../tool-call-stream';

describe('ToolCallAccumulator', () => {
  it('собирает аргументы из дельт и валидирует только после finish_reason', () => {
    const accumulator = new ToolCallAccumulator();
    accumulator.pushDelta({ index: 0, id: 'call-1', function: { name: 'read_file' } });
    accumulator.pushDelta({ index: 0, function: { arguments: '{"path":"src/' } });
    // Промежуточный JSON ещё неполный, но ничего не парсим и не исполняем.
    expect(accumulator.hasPartials).toBe(true);
    expect(accumulator.finalize({ interrupted: true }).toolCalls).toEqual([]);

    accumulator.pushDelta({ index: 0, function: { arguments: 'App.tsx"}' } });
    accumulator.setFinishReason('tool_calls');

    const result = accumulator.finalize();
    expect(result.finishReason).toBe('tool_calls');
    expect(result.truncated).toBe(false);
    expect(result.toolCalls).toEqual([
      { id: 'call-1', name: 'read_file', args: { path: 'src/App.tsx' } },
    ]);
  });

  it('не отдаёт оборванный по лимиту вызов как валидный tool_call', () => {
    const accumulator = new ToolCallAccumulator();
    accumulator.pushDelta({
      index: 0,
      id: 'big-1',
      function: {
        name: 'create_file',
        arguments: '{"path":"src/Big.tsx","content":"export const x =',
      },
    });
    accumulator.setFinishReason('length');

    const result = accumulator.finalize();
    expect(result.truncated).toBe(true);
    expect(result.toolCalls).toEqual([]);
    expect(result.incomplete).toBe(true);
  });

  it('не исполняет вызовы при finish_reason stop', () => {
    const accumulator = new ToolCallAccumulator();
    accumulator.pushDelta({
      index: 0,
      id: 'c1',
      function: { name: 'create_file', arguments: '{"path":"src/A.tsx","content":"text"}' },
    });
    accumulator.setFinishReason('stop');

    const result = accumulator.finalize();
    expect(result.toolCalls).toEqual([]);
    expect(result.incomplete).toBe(true);
  });

  it('сортирует несколько вызовов и сохраняет ошибку битого JSON', () => {
    const accumulator = new ToolCallAccumulator();
    accumulator.pushDelta({
      index: 1,
      id: 'c2',
      function: { name: 'delete_file', arguments: '{"path":"src/Old.tsx"}' },
    });
    accumulator.pushDelta({
      index: 0,
      id: 'c1',
      function: { name: 'create_file', arguments: '{"path":"src/A.tsx","content":"export' },
    });
    accumulator.setFinishReason('tool_calls');

    const result = accumulator.finalize();
    expect(result.toolCalls.map((call) => call.name)).toEqual(['create_file', 'delete_file']);
    expect(result.toolCalls[0].argumentError).toContain('неполный');
    expect(result.toolCalls[0].rawArgs).toBe('{"path":"src/A.tsx","content":"export');
  });

  it('считает finish_reason tool_calls единственным строгим финалом вызовов', () => {
    expect(isFinalToolCallFinish('tool_calls')).toBe(true);
    expect(isFinalToolCallFinish(null)).toBe(true);
    expect(isFinalToolCallFinish('stop')).toBe(false);
    expect(isFinalToolCallFinish('length')).toBe(false);
  });
});
