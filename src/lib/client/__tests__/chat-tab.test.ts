import { describe, it, expect } from 'vitest';

import { defaultChatTab } from '../chat-tab';

describe('defaultChatTab', () => {
  it('в dev-контурах открывает агента: он пишет код', () => {
    expect(defaultChatTab('dev_solo')).toBe('agent');
    expect(defaultChatTab('dev_team')).toBe('agent');
  });

  it('в учебных контурах открывает наставника', () => {
    expect(defaultChatTab('learn_with_teacher')).toBe('mentor');
    expect(defaultChatTab('learn_solo')).toBe('mentor');
  });
});
