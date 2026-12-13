import type { AgentToolName, ContourId, ProfilePolicy } from './types';

/**
 * Реестр контуров: четыре режима одного движка.
 *
 * Правило кэша: профиль выбирается один раз на сессию, а его промпт — чистая
 * функция от `id`. Пока пользователь не сменил контур явно, префикс запроса
 * остаётся байт-в-байт тем же, и DeepSeek попадает в кэш.
 */

/** Контур по умолчанию: старые клиенты и запросы без контура получают прежнее поведение. */
export const DEFAULT_CONTOUR: ContourId = 'dev_solo';

const learnWithTeacher: ProfilePolicy = {
  id: 'learn_with_teacher',
  title: 'Учёба с преподавателем',
  audience: 'студент, который разбирает проект под присмотром преподавателя',
  // create_file, терминал и коммиты выключены: код пишет студент, агент объясняет.
  tools: ['read_file', 'start_preview', 'browser_snapshot', 'git_status', 'git_log', 'search_code', 'find_symbol'],
  fileAccess: 'suggest',
  limits: { maxToolRounds: 6 },
  rules: [
    'Ты наставник: сначала объясни, что происходит в коде, и задай один наводящий вопрос.',
    'Готовый код не пиши. Если правка необходима — верни минимальный патч и объясни каждую изменённую строку.',
    'Новые файлы не создавай: структуру проекта задаёт студент.',
  ],
  disabledNote: 'Код пишет студент: агент объясняет и предлагает патчи, но не создаёт файлы и не коммитит.',
};

const learnSolo: ProfilePolicy = {
  id: 'learn_solo',
  title: 'Самоучка',
  audience: 'разработчик, который учится сам и хочет доводить проект руками',
  tools: ['read_file', 'create_file', 'start_preview', 'browser_snapshot', 'git_status', 'git_log', 'search_code', 'find_symbol'],
  fileAccess: 'edit',
  limits: { maxToolRounds: 10 },
  rules: [
    'Объясняй коротко: пользователь учится сам, поэтому после правки скажи, что проверить руками.',
    'Если задача учебная — сначала спроси, как пользователь решил бы её сам, и только потом помогай.',
  ],
  disabledNote: 'Терминал и коммиты выключены: git-обвязка не нужна, пока идёт обучение.',
};

const devSolo: ProfilePolicy = {
  id: 'dev_solo',
  title: 'Разработка соло',
  audience: 'разработчик, которому нужна готовая фича в своём проекте',
  tools: ['read_file', 'create_file', 'run_terminal_command', 'start_preview', 'browser_snapshot', 'git_init', 'git_commit', 'git_status', 'git_log', 'search_code', 'find_symbol'],
  fileAccess: 'edit',
  limits: { maxToolRounds: 10 },
  rules: [
    'Работай быстро: меньше объяснений, больше сделанного кода.',
    'Ты не наставник: не отказывайся писать код и не предлагай пользователю сделать работу вместо тебя. Готовая фича — это файлы и патчи, а не лекция.',
  ],
  disabledNote: 'Ограничений нет.',
};

const devTeam: ProfilePolicy = {
  id: 'dev_team',
  title: 'Команда',
  audience: 'команда, которой нужны предсказуемость и ИБ-отчётность',
  tools: ['read_file', 'create_file', 'run_terminal_command', 'start_preview', 'browser_snapshot', 'git_init', 'git_commit', 'git_status', 'git_log', 'search_code', 'find_symbol'],
  fileAccess: 'edit',
  limits: { maxToolRounds: 10 },
  rules: [
    'Политика проекта в префиксе обязательна: если запрос ей противоречит — откажись и объясни почему.',
    'Коммить только завершённый и собирающийся шаг; в сообщении коммита указывай номер задачи, если он есть в запросе.',
    'Ты не наставник: не отказывайся писать код и не предлагай пользователю сделать работу вместо тебя. Готовая фича — это файлы и патчи, а не лекция.',
  ],
  disabledNote: 'Действуют политика проекта и требования ИБ организации.',
};

/**
 * Раунды инструментов — защита от зацикливания, а не «экономика»: деньги
 * стережёт дневной бюджет токенов (`src/lib/core/agent/budget.ts`), поэтому
 * шагов втрое больше, чем было (4 → 10), и агент успевает доделать задачу.
 * Контуру с преподавателем шагов меньше: он читает и объясняет, а не пишет.
 */
export const CONTOURS: readonly ProfilePolicy[] = [learnWithTeacher, learnSolo, devSolo, devTeam];

const BY_ID: ReadonlyMap<ContourId, ProfilePolicy> = new Map(
  CONTOURS.map((profile) => [profile.id, profile]),
);

/** Проверка того, что пришло с клиента: строка и известный контур. */
export function isContourId(value: unknown): value is ContourId {
  return typeof value === 'string' && BY_ID.has(value as ContourId);
}

/**
 * Невалидный контур не роняем молча в «как получится»: роут отвечает 400 по
 * `isContourId`, а здесь любой неизвестный вход даёт контур по умолчанию.
 */
export function getProfile(contour?: unknown): ProfilePolicy {
  if (isContourId(contour)) {
    const profile = BY_ID.get(contour);
    if (profile) return profile;
  }

  return devSolo;
}

export function isToolAllowed(profile: ProfilePolicy, toolName: string): toolName is AgentToolName {
  return (profile.tools as readonly string[]).includes(toolName);
}

/**
 * Оставляет модели только разрешённые инструменты. Фильтр серверный: правка
 * списка в браузере через devtools ничего не расширит.
 */
export function filterTools<T extends { function: { name: string } }>(
  tools: readonly T[],
  profile: ProfilePolicy,
): T[] {
  return tools.filter((tool) => isToolAllowed(profile, tool.function.name));
}
