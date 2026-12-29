import type { AgentMessage } from './history';

/**
 * GitHub в динамической части контекста: логин подключённого аккаунта и
 * репозиторий, привязанный к проекту.
 *
 * Почему не в промпте: логин и привязка у каждого пользователя свои, а
 * инструкция контура — часть кэш-префикса и обязана быть байт-в-байт. Поэтому
 * блок едет отдельным system-сообщением после правил проекта и не трогает ни
 * первый system-месседж (скелет), ни второй (инструкция контура).
 *
 * Модуль чистый: его используют сервер (собрать блок из KV и `github_links`) и
 * тесты.
 */

export const GITHUB_CONTEXT_PREFIX = '[GITHUB]';

export interface GithubContextInfo {
  /** Логин подключённого аккаунта: из него складывается `owner/repo`. */
  login: string | null;
  /** Репозиторий, уже привязанный к этому проекту (`owner/repo`). */
  repo?: string | null;
  /** Ветка привязки; пусто — `main`. */
  branch?: string | null;
}

/** Текст блока либо `null`, если GitHub не подключён. */
export function formatGithubContextBlock(info: GithubContextInfo): string | null {
  const login = (info.login ?? '').trim().replace(/^@/, '');
  if (!login) return null;

  const lines = [
    `${GITHUB_CONTEXT_PREFIX} GitHub подключён: владелец новых репозиториев — @${login}.`,
    `В github_push, github_enable_pages, github_set_secret и github_check_build указывай repo как ${login}/<имя>, если пользователь не назвал другой owner; имя нового репозитория бери из названия проекта.`,
  ];

  const repo = (info.repo ?? '').trim();
  if (repo) {
    const branch = (info.branch ?? '').trim() || 'main';
    lines.push(
      `Проект уже привязан к репозиторию ${repo} (ветка ${branch}): push и проверка сборки идут туда, пока пользователь не попросит другой репозиторий.`,
    );
  }

  return lines.join('\n');
}

/**
 * Вставляет блок GitHub после ведущих system-сообщений: кэш-префикс и
 * инструкция контура остаются на месте, а логин виден с первого раунда.
 */
export function injectGithubContext(
  messages: readonly AgentMessage[],
  info: GithubContextInfo,
): AgentMessage[] {
  const block = formatGithubContextBlock(info);
  if (!block) return [...messages];
  if (messages.some((message) => message.content?.includes(GITHUB_CONTEXT_PREFIX))) {
    return [...messages];
  }

  let head = 0;
  while (head < messages.length && messages[head].role === 'system') head += 1;

  return [
    ...messages.slice(0, head),
    { role: 'system', content: block },
    ...messages.slice(head),
  ];
}
