import { describe, it, expect } from 'vitest';

import { defaultChatTab } from '../chat-tab';

describe('defaultChatTab', () => {
  it('в контуре разработки открывает агента: он пишет код', () => {
    expect(defaultChatTab('dev_solo')).toBe('agent');
  });

  it('в контуре наставника открывает наставника', () => {
    expect(defaultChatTab('learn_with_teacher')).toBe('mentor');
  });
});
