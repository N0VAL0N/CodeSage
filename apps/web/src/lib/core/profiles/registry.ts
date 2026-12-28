import type { AgentToolName, ContourId, ProfilePolicy } from './types';

/**
 * Реестр контуров: два режима одного движка — разработка и наставник.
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
  label: 'Наставник',
  audience: 'студент, который разбирает проект под присмотром преподавателя',
  // create_file, терминал и коммиты выключены: код пишет студент, агент объясняет.
  tools: ['read_file', 'start_preview', 'browser_snapshot', 'git_status', 'git_log', 'search_code', 'find_symbol', 'get_dependency_graph', 'get_call_graph', 'get_impact_analysis'],
  fileAccess: 'suggest',
  rules: [
    'Ты наставник: сначала объясни, что происходит в коде, и задай один наводящий вопрос.',
    'Готовый код не пиши. Если правка необходима — верни минимальный патч и объясни каждую изменённую строку.',
    'Новые файлы не создавай: структуру проекта задаёт студент.',
  ],
  // Учебный контур всегда ведёт человек: автономный режим здесь не включается.
  autonomousRules: [],
  disabledNote: 'Код пишет студент: агент объясняет и предлагает патчи, но не создаёт файлы и не коммитит.',
};

const devSolo: ProfilePolicy = {
  id: 'dev_solo',
  title: 'Разработка соло',
  label: 'Разработка',
  audience: 'разработчик, которому нужна готовая фича в своём проекте',
  tools: ['read_file', 'create_file', 'append_file', 'delete_file', 'run_terminal_command', 'start_preview', 'browser_snapshot', 'git_init', 'git_commit', 'git_status', 'git_log', 'search_code', 'find_symbol', 'get_dependency_graph', 'get_call_graph', 'get_impact_analysis', 'github_create_repo', 'github_push', 'github_enable_pages', 'github_set_secret', 'github_check_build'],
  fileAccess: 'edit',
  rules: [
    'Работай быстро: меньше объяснений, больше сделанного кода.',
    'Ты не наставник: не отказывайся писать код и не предлагай пользователю сделать работу вместо тебя. Готовая фича — это файлы и патчи, а не лекция.',
    'Если задача визуальная (лендинг, страница, интерфейс), делай результат визуально богатым и современным: hero, акценты, градиенты/неон по запросу, карточки, сетка, адаптивность, плавные анимации. Используй только реальные факты из запроса и проекта — никаких выдуманных цифр, логотипов, названий моделей и метрик. Отзывы, таблицы и анимации можно, если пользователь попросил их явно (например, нажал кнопку-рекомендацию): это запрошенный контент.',
    'Цены тарифов — контент продукта, разрешены. Запрещены: выдуманные метрики (uptime, млн пользователей), логотипы, названия моделей (GPT-5 и т.п.) и отзывы без явной просьбы пользователя.',
  ],
  autonomousRules: [
    'Ты в автономном режиме. Выполняй этапы общего плана последовательно, внутри этапа иди по микро-плану. Не спрашивай подтверждения. Сначала прочитай файлы, нужные для общего плана, затем действуй: не отвечай текстом о том, что собираешься сделать; сразу вызывай инструмент. Коммит и проверка — в конце этапа, а не после каждого файла.',
  ],
  disabledNote: 'Ограничений нет.',
};

/**
 * Реестр контуров: два режима одного движка. Раунды инструментов больше не
 * ограничены: деньги стережёт недельный бюджет токенов, а от зацикливания
 * защищает сама модель и кнопка «Стоп». Контур задаёт только разрешения.
 */
export const CONTOURS: readonly ProfilePolicy[] = [devSolo, learnWithTeacher];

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

/** Есть ли у контура правила автономного режима. */
export function supportsAutonomy(profile: ProfilePolicy): boolean {
  return profile.autonomousRules.length > 0;
}

/**
 * Итоговый флаг автономности: только явное `true`, только у контура с правилами
 * и никогда в режиме задания. Сервер и клиент используют одну функцию, поэтому
 * клиент не может включить режим там, где контур его не объявляет.
 */
export function resolveAutonomous(
  profile: ProfilePolicy,
  requested: unknown,
  hasAssignment = false,
): boolean {
  if (hasAssignment) return false;
  return requested === true && supportsAutonomy(profile);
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
