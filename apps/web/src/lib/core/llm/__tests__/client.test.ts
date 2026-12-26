import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { create } = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock('openai', () => ({
  default: class {
    chat = { completions: { create } };
  },
}));

import {
  DEFAULT_AGENT_MAX_TOKENS,
  agentMaxTokens,
  askAgentStream,
} from '../client';

function streamOf(chunks: unknown[]) {
  return {
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk;
    },
  };
}

const originalKey = process.env.DEEPSEEK_API_KEY;
const originalMaxTokens = process.env.AGENT_MAX_TOKENS;

beforeEach(() => {
  process.env.DEEPSEEK_API_KEY = 'test-key';
  delete process.env.AGENT_MAX_TOKENS;
  create.mockReset();
});

afterEach(() => {
  if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY;
  else process.env.DEEPSEEK_API_KEY = originalKey;
  if (originalMaxTokens === undefined) delete process.env.AGENT_MAX_TOKENS;
  else process.env.AGENT_MAX_TOKENS = originalMaxTokens;
});

describe('askAgentStream', () => {
  it('собирает tool_call из дельт и валидирует его после finish_reason', async () => {
    create.mockResolvedValueOnce(
      streamOf([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call-1',
                    function: { name: 'create_file', arguments: '{"path":"src/Big.tsx","content":"abc' },
                  },
                ],
              },
              finish_reason: null,
            },
          ],
        },
        {
          choices: [
            {
              delta: { tool_calls: [{ index: 0, function: { arguments: 'def"}' } }]},
              finish_reason: 'tool_calls',
            },
          ],
        },
      ]),
    );

    const result = await askAgentStream([], []);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ max_tokens: DEFAULT_AGENT_MAX_TOKENS }),
      expect.anything(),
    );
    expect(result.toolCalls).toEqual([
      { id: 'call-1', name: 'create_file', args: { path: 'src/Big.tsx', content: 'abcdef' } },
    ]);
    expect(result.truncated).toBeUndefined();
    expect(result.finishReason).toBe('tool_calls');
  });

  it('не исполняет оборванный по лимиту вызов и сообщает truncated', async () => {
    create.mockResolvedValueOnce(
      streamOf([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'big-1',
                    function: { name: 'create_file', arguments: '{"path":"src/Big.tsx","content":"abc' },
                  },
                ],
              },
              finish_reason: null,
            },
          ],
        },
        { choices: [{ delta: {}, finish_reason: 'length' }] },
      ]),
    );

    const result = await askAgentStream([], []);

    expect(result.toolCalls).toEqual([]);
    expect(result.truncated).toBe(true);
    expect(result.finishReason).toBe('length');
  });

  it('читает AGENT_MAX_TOKENS из env и падает на дефолт при мусоре', () => {
    process.env.AGENT_MAX_TOKENS = '12000';
    expect(agentMaxTokens()).toBe(12000);
    process.env.AGENT_MAX_TOKENS = 'oops';
    expect(agentMaxTokens()).toBe(DEFAULT_AGENT_MAX_TOKENS);
  });
});
