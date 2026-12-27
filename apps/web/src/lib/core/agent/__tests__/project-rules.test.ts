import { describe, expect, it } from 'vitest';

import type { AgentMessage } from '../history';
import {
  PROJECT_RULES_PREFIX,
  formatProjectRulesBlock,
  injectProjectRules,
  pickRulePaths,
  ruleFileKind,
  sanitizeProjectRules,
} from '../project-rules';

describe('правила проекта', () => {
  it('узнаёт только корневые имена файлов правил', () => {
    expect(ruleFileKind('AGENTS.md')).toBe('AGENTS.md');
    expect(ruleFileKind('./AGENTS.md')).toBe('AGENTS.md');
    expect(ruleFileKind('hardcode.md')).toBe('HARDCODE.md');
    expect(ruleFileKind('.codesage/rules.md')).toBe('.codesage/rules.md');
    expect(ruleFileKind('src/AGENTS.md')).toBeNull();
    expect(ruleFileKind('README.md')).toBeNull();
  });

  it('собирает пути правил в фиксированном порядке и без дублей', () => {
    const paths = pickRulePaths(['.codesage/rules.md', 'src/App.tsx', 'HARDCODE.md', 'AGENTS.md', 'AGENTS.md']);

    expect(paths).toEqual(['AGENTS.md', 'HARDCODE.md', '.codesage/rules.md']);
    expect(pickRulePaths(['src/App.tsx'])).toEqual([]);
  });

  it('отбрасывает чужие пути, пустой текст и лишнюю длину', () => {
    const rules = sanitizeProjectRules([
      { path: 'src/AGENTS.md', content: 'не правило' },
      { path: 'AGENTS.md', content: '   ' },
      { path: 'HARDCODE.md', content: 'x'.repeat(20_000) },
      'мусор',
      null,
    ]);

    expect(rules).toHaveLength(1);
    expect(rules[0].path).toBe('HARDCODE.md');
    expect(rules[0].content.length).toBeLessThan(20_000);
  });

  it('вставляет блок третьим system-сообщением и не трогает кэш-префикс', () => {
    const messages: AgentMessage[] = [
      { role: 'system', content: 'CACHE PREFIX' },
      { role: 'system', content: 'INSTRUCTION' },
      { role: 'user', content: 'привет' },
    ];

    const result = injectProjectRules(messages, [{ path: 'AGENTS.md', content: 'Правило: не ломать кэш.' }]);

    expect(result).toHaveLength(4);
    expect(result[0].content).toBe('CACHE PREFIX');
    expect(result[1].content).toBe('INSTRUCTION');
    expect(result[2].content).toContain(PROJECT_RULES_PREFIX);
    expect(result[2].content).toContain('не ломать кэш');
    expect(result[3]).toEqual({ role: 'user', content: 'привет' });
  });

  it('без правил ничего не добавляет и не дублирует блок', () => {
    const messages: AgentMessage[] = [
      { role: 'system', content: 'CACHE PREFIX' },
      { role: 'system', content: 'INSTRUCTION' },
    ];

    expect(injectProjectRules(messages, [])).toEqual(messages);

    const withRules = injectProjectRules(messages, [{ path: 'AGENTS.md', content: 'Правило.' }]);
    expect(injectProjectRules(withRules, [{ path: 'AGENTS.md', content: 'Правило.' }])).toEqual(withRules);
    expect(formatProjectRulesBlock([])).toBeNull();
  });
});
