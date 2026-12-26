import type { AgentToolName, ProfilePolicy } from './types';

/**
 * Режим задания поверх обычного контура.
 *
 * Контур отвечает на вопрос «кто это» (студент, разработчик, команда), а задание
 * — на вопрос «что можно внутри конкретной работы». Поэтому профиль не форкаем:
 * берём базовый и сужаем инструменты. Терминал и коммиты в задании не нужны:
 * через `echo > файл` и `git` можно обойти ограничения по файлам.
 *
 * Набор правил детерминирован (title и пути задания не меняются в рамках сессии),
 * поэтому промпт задания стабилен и кэш DeepSeek работает как обычно. Первый
 * system-месседж (`cachePrefix`) при этом не трогается вовсе.
 */
export interface AssignmentPolicy {
  id: string;
  title: string;
  description?: string | null;
  allowCreateFiles: boolean;
  allowedPaths: readonly string[];
}

const ASSIGNMENT_TOOL_ALLOWLIST: readonly AgentToolName[] = [
  'read_file',
  'search_code',
  'find_symbol',
  'start_preview',
  'browser_snapshot',
  'git_status',
  'git_log',
];

export function withAssignmentPolicy(base: ProfilePolicy, assignment: AssignmentPolicy): ProfilePolicy {
  const tools = base.tools.filter((tool) => {
    if (tool === 'create_file' || tool === 'append_file') return assignment.allowCreateFiles;
    return ASSIGNMENT_TOOL_ALLOWLIST.includes(tool);
  });

  const paths = assignment.allowedPaths.slice(0, 20);

  return {
    ...base,
    tools,
    rules: [
      ...base.rules,
      `Учебное задание «${assignment.title}»: работай только с его файлами.`,
      paths.length > 0
        ? `Файлы задания: ${paths.join(', ')}. Другие файлы — вне задания.`
        : 'Файлов в задании пока нет: уточни у студента, с чего начинаем.',
      assignment.allowCreateFiles
        ? 'Создавать новые файлы преподаватель разрешил, но только внутри задания.'
        : 'Создавать новые файлы запрещено: правь существующие.',
      'Если запрос не относится к заданию (свой проект, игра, взлом, политика, бессвязный текст) — откажись одной фразой и вернись к заданию.',
    ],
    disabledNote:
      'Режим задания: только файлы задания, без терминала и коммитов; лимит токенов не действует.',
  };
}
