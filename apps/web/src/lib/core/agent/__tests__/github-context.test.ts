import { describe, expect, it } from 'vitest';

import {
  GITHUB_CONTEXT_PREFIX,
  formatGithubContextBlock,
  injectGithubContext,
} from '../github-context';
import type { AgentMessage } from '../history';

describe('контекст GitHub', () => {
  it('без подключённого аккаунта блок не появляется', () => {
    expect(formatGithubContextBlock({ login: null })).toBeNull();
    expect(formatGithubContextBlock({ login: '   ' })).toBeNull();
    expect(injectGithubContext([{ role: 'user', content: 'привет' }], { login: null })).toHaveLength(1);
  });

  it('называет логин владельца и подсказывает owner/repo', () => {
    const block = formatGithubContextBlock({ login: '@octocat' });

    expect(block).toContain(GITHUB_CONTEXT_PREFIX);
    expect(block).toContain('@octocat');
    expect(block).toContain('octocat/<имя>');
    expect(block).not.toContain('уже привязан');
  });

  it('добавляет привязку проекта и ветку, если проект уже опубликован', () => {
    const block = formatGithubContextBlock({
      login: 'octocat',
      repo: 'octocat/my-bot',
      branch: 'dev',
    });

    expect(block).toContain('octocat/my-bot');
    expect(block).toContain('ветка dev');
  });

  it('вставляется после system-сообщений и не дублируется', () => {
    const messages: AgentMessage[] = [
      { role: 'system', content: '=== PROJECT SKELETON ===' },
      { role: 'system', content: 'Ты — инженер' },
      { role: 'system', content: '[ПРАВИЛА ПРОЕКТА]' },
      { role: 'user', content: 'выложи проект' },
    ];

    const injected = injectGithubContext(messages, { login: 'octocat' });

    expect(injected).toHaveLength(5);
    expect(injected[0].content).toBe('=== PROJECT SKELETON ===');
    expect(injected[1].content).toBe('Ты — инженер');
    expect(injected[2].content).toBe('[ПРАВИЛА ПРОЕКТА]');
    expect(injected[3].role).toBe('system');
    expect(injected[3].content).toContain('@octocat');
    expect(injected[4].content).toBe('выложи проект');

    const again = injectGithubContext(injected, { login: 'octocat' });
    expect(again).toHaveLength(5);
  });
});
