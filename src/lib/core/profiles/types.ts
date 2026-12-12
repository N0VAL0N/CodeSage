/**
 * Контур — это профиль агента как данные: какие инструменты разрешены, сколько
 * раундов он делает, применяются ли патчи автоматически и что дописать в промпт.
 *
 * Логику под контур не форкаем: `runner` и `/api/agent/chat` одинаковы для всех,
 * а различия живут в `registry.ts`.
 */

export type ContourId = 'learn_with_teacher' | 'learn_solo' | 'dev_solo' | 'dev_team';

export const CONTOUR_IDS: readonly ContourId[] = [
  'learn_with_teacher',
  'learn_solo',
  'dev_solo',
  'dev_team',
];

/** Имена должны совпадать с определениями в `src/lib/ide/tools/*` — это проверяет тест. */
export type AgentToolName =
  | 'read_file'
  | 'create_file'
  | 'run_terminal_command'
  | 'start_preview'
  | 'git_init'
  | 'git_commit'
  | 'git_status'
  | 'git_log'
  | 'browser_snapshot'
  | 'search_code'
  | 'find_symbol';

/** Порядок совпадает с порядком определений в `src/lib/ide/tools/*` — это проверяет тест. */
export const ALL_TOOL_NAMES: readonly AgentToolName[] = [
  'read_file',
  'create_file',
  'start_preview',
  'run_terminal_command',
  'git_init',
  'git_commit',
  'git_status',
  'git_log',
  'browser_snapshot',
  'search_code',
  'find_symbol',
];

/**
 * Что агент может делать с файлами:
 * - `suggest` — только предложить патч (применяет человек): так работает контур с преподавателем;
 * - `edit` — патчи применяются движком сразу.
 */
export type FileAccess = 'suggest' | 'edit';

export interface ProfileLimits {
  /** Сколько раундов «модель → инструменты» агент делает до сдачи. */
  maxToolRounds: number;
}

export interface ProfilePolicy {
  id: ContourId;
  /** Как контур называется в UI. */
  title: string;
  /** Кого этот контур обслуживает — попадает в системный промпт. */
  audience: string;
  /** Полный список разрешённых инструментов: всё остальное сервер модели не показывает. */
  tools: readonly AgentToolName[];
  fileAccess: FileAccess;
  limits: ProfileLimits;
  /** Дополнительные правила промпта: детерминированы, поэтому кэш-префикс контура стабилен. */
  rules: readonly string[];
  /** Чего в контуре нет — показываем пользователю честно. */
  disabledNote: string;
}
