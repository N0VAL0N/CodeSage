/**
 * Контур — это профиль агента как данные: какие инструменты разрешены,
 * применяются ли патчи автоматически и что дописать в промпт.
 *
 * Логику под контур не форкаем: `runner` и `/api/agent/chat` одинаковы для всех,
 * а различия живут в `registry.ts`. Количество шагов контур не задаёт: раунды
 * не ограничены, стоимость стережёт недельная квота токенов.
 */

export type ContourId = 'learn_with_teacher' | 'dev_solo';

export const CONTOUR_IDS: readonly ContourId[] = ['dev_solo', 'learn_with_teacher'];

/** Имена должны совпадать с определениями в `src/lib/ide/tools/*` — это проверяет тест. */
export type AgentToolName =
  | 'read_file'
  | 'create_file'
  | 'append_file'
  | 'delete_file'
  | 'run_terminal_command'
  | 'start_preview'
  | 'git_init'
  | 'git_commit'
  | 'git_status'
  | 'git_log'
  | 'browser_snapshot'
  | 'search_code'
  | 'find_symbol'
  | 'get_dependency_graph'
  | 'get_call_graph'
  | 'get_impact_analysis'
  | 'github_create_repo'
  | 'github_push'
  | 'github_enable_pages'
  | 'github_set_secret'
  | 'github_check_build';

/** Порядок совпадает с порядком определений в `src/lib/ide/tools/*` — это проверяет тест. */
export const ALL_TOOL_NAMES: readonly AgentToolName[] = [
  'read_file',
  'create_file',
  'append_file',
  'delete_file',
  'start_preview',
  'run_terminal_command',
  'git_init',
  'git_commit',
  'git_status',
  'git_log',
  'browser_snapshot',
  'search_code',
  'find_symbol',
  'get_dependency_graph',
  'get_call_graph',
  'get_impact_analysis',
  'github_create_repo',
  'github_push',
  'github_enable_pages',
  'github_set_secret',
  'github_check_build',
];

/**
 * Что агент может делать с файлами:
 * - `suggest` — только предложить патч (применяет человек): так работает контур с преподавателем;
 * - `edit` — патчи применяются движком сразу.
 */
export type FileAccess = 'suggest' | 'edit';

export interface ProfilePolicy {
  id: ContourId;
  /** Полное имя контура: попадает в системный промпт, поэтому менять его — инвалидация кэша. */
  title: string;
  /** Короткая подпись для меню и настроек: пользователю достаточно «Разработка» и «Наставник». */
  label: string;
  /** Кого этот контур обслуживает — попадает в системный промпт. */
  audience: string;
  /** Полный список разрешённых инструментов: всё остальное сервер модели не показывает. */
  tools: readonly AgentToolName[];
  fileAccess: FileAccess;
  /** Дополнительные правила промпта: детерминированы, поэтому кэш-префикс контура стабилен. */
  rules: readonly string[];
  /**
   * Правила автономного режима: пустой список — режим в контуре недоступен.
   * Дописываются к промпту только при явно включённом режиме, поэтому обычный
   * промпт контура и кэш-префикс не меняются.
   */
  autonomousRules: readonly string[];
  /** Чего в контуре нет — показываем пользователю честно. */
  disabledNote: string;
}
