import { describe, expect, it } from 'vitest';

import { groupChatEvents, type ChatEventItem } from '../chat-events';

function event(id: string, name?: string, detail = ''): ChatEventItem {
  return { id, name, label: name ? `[${name}]` : 'патч', detail };
}

describe('groupChatEvents', () => {
  it('склеивает подряд идущие read_file/run_terminal_command/git_status', () => {
    const timeline = groupChatEvents([
      event('1', 'read_file', 'App.tsx'),
      event('2', 'read_file', 'main.tsx'),
      event('3', 'git_status', 'clean'),
    ]);

    expect(timeline).toHaveLength(1);
    expect(timeline[0]).toMatchObject({
      kind: 'group',
      detail: 'clean',
    });
    if (timeline[0].kind === 'group') {
      expect(timeline[0].events).toHaveLength(3);
      expect(timeline[0].label).toContain('3 шага');
    }
  });

  it('не склеивает через патч: это другой этап работы', () => {
    const timeline = groupChatEvents([
      event('1', 'read_file', 'App.tsx'),
      { id: '2', name: 'src/App.tsx', label: 'патч src/App.tsx', detail: 'применён' },
      event('3', 'read_file', 'main.tsx'),
    ]);

    expect(timeline.map((entry) => entry.kind)).toEqual(['event', 'event', 'event']);
  });

  it('одиночный инструмент не прячет в свёрнутый блок', () => {
    const timeline = groupChatEvents([event('1', 'read_file', 'App.tsx')]);

    expect(timeline).toEqual([{ kind: 'event', event: event('1', 'read_file', 'App.tsx') }]);
  });

  it('события без имени остаются отдельными блоками', () => {
    const timeline = groupChatEvents([
      { id: '1', label: '[read_file]', detail: 'старый формат' },
      { id: '2', label: '[read_file]', detail: 'старый формат' },
    ]);

    expect(timeline).toHaveLength(2);
  });

  it('смешанная серия получает общий заголовок и последний результат', () => {
    const timeline = groupChatEvents([
      event('1', 'read_file', 'App.tsx'),
      event('2', 'run_terminal_command', 'npm test: 0 ошибок'),
    ]);

    expect(timeline[0]).toMatchObject({
      kind: 'group',
      label: 'Изучение проекта · 2 шага',
      detail: 'npm test: 0 ошибок',
    });
  });
});
