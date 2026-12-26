/**
 * Группировка шагов агента для чата.
 *
 * Cline показывает длинную серию «прочитал файл / проверил git / выполнил
 * команду» одним сворачиваемым блоком, а не лестницей отдельных `<details>`.
 * Здесь только чистая логика: интерфейс рисует результат, а правило остаётся
 * тестируемым без React.
 *
 * Группируем строго **подряд идущие** события одного набора инструментов:
 * патч между двумя `read_file` — это уже другой этап работы, и склеивать его
 * с чтением нельзя.
 */

export interface ChatEventItem {
  id: string;
  /** Короткая подпись: `read_file`, `патч src/App.tsx`. */
  label: string;
  /** Подробность события: ответ инструмента или ошибка. */
  detail: string;
  /**
   * Имя инструмента без UI-обвязки. Нужно, чтобы отличить `read_file` от
   * патча: старые события без имени остаются отдельными блоками.
   */
  name?: string;
}

type GroupedToolName = 'read_file' | 'run_terminal_command' | 'git_status';

const GROUPED_TOOLS: ReadonlySet<string> = new Set<GroupedToolName>([
  'read_file',
  'run_terminal_command',
  'git_status',
]);

const GROUP_TITLES: Record<GroupedToolName, string> = {
  read_file: 'Изучение файлов',
  run_terminal_command: 'Терминал',
  git_status: 'Git',
};

export type ChatTimelineEntry =
  | { kind: 'event'; event: ChatEventItem }
  | {
      kind: 'group';
      id: string;
      events: ChatEventItem[];
      label: string;
      detail: string;
    };

function isGrouped(event: ChatEventItem): event is ChatEventItem & { name: GroupedToolName } {
  return typeof event.name === 'string' && GROUPED_TOOLS.has(event.name);
}

/** Русское склонение для счётчика шагов. */
function stepWord(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'шаг';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'шага';
  return 'шагов';
}

function groupLabel(events: ReadonlyArray<ChatEventItem & { name: GroupedToolName }>): string {
  const names = new Set(events.map((event) => event.name));

  if (names.size === 1) {
    const name = events[0].name;
    return `${GROUP_TITLES[name]} · ${events.length} ${stepWord(events.length)}`;
  }

  return `Изучение проекта · ${events.length} ${stepWord(events.length)}`;
}

/** Итог серии: последний непустой ответ инструмента — именно он важен модели. */
function groupDetail(events: ReadonlyArray<ChatEventItem>): string {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const detail = events[index].detail.trim();
    if (detail.length > 0) return detail;
  }

  return 'готово';
}

/**
 * Превращает плоский список событий в ленту чата.
 * Одиночное событие не прячем в свёрнутый блок: пользователю полезно видеть,
 * что именно прочитано, без лишнего клика.
 */
export function groupChatEvents(events: readonly ChatEventItem[]): ChatTimelineEntry[] {
  const timeline: ChatTimelineEntry[] = [];
  let index = 0;

  while (index < events.length) {
    const first = events[index];

    if (!isGrouped(first)) {
      timeline.push({ kind: 'event', event: first });
      index += 1;
      continue;
    }

    const group: Array<ChatEventItem & { name: GroupedToolName }> = [first];
    let next = index + 1;

    while (next < events.length) {
      const candidate = events[next];
      if (!isGrouped(candidate)) break;
      group.push(candidate);
      next += 1;
    }

    if (group.length === 1) {
      timeline.push({ kind: 'event', event: first });
    } else {
      timeline.push({
        kind: 'group',
        id: `group-${first.id}`,
        events: group,
        label: groupLabel(group),
        detail: groupDetail(group),
      });
    }

    index = next;
  }

  return timeline;
}
