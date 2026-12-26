import { describe, expect, it, vi } from 'vitest';

import { notifyTool, type AgentToolEvent } from '../tool-events';

describe('notifyTool', () => {
  it('отдаёт событие в onTool, не смешивая с текстом ответа', () => {
    const onTool = vi.fn();
    const onChunk = vi.fn();
    const event: AgentToolEvent = { kind: 'tool', name: 'read_file', detail: 'прочитан' };

    notifyTool(event, onTool, onChunk);

    expect(onTool).toHaveBeenCalledWith(event);
    expect(onChunk).not.toHaveBeenCalled();
  });

  it('без onTool пишет строку в onChunk для обратной совместимости', () => {
    const onChunk = vi.fn();

    notifyTool({ kind: 'tool', name: 'read_file', detail: 'прочитан' }, undefined, onChunk);
    notifyTool({ kind: 'patch', name: 'src/App.tsx', detail: 'применён' }, undefined, onChunk);

    expect(onChunk).toHaveBeenNthCalledWith(1, '[read_file] прочитан');
    expect(onChunk).toHaveBeenNthCalledWith(2, '[patch] src/App.tsx: применён');
  });
});
