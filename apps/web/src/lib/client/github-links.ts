/**
 * Привязка проекта песочницы к репозиторию GitHub на клиенте.
 *
 * Сразу пишем в localStorage под ключом проекта (`codesage:github-link:<id>`):
 * панель «GitHub» открывается с заполненным репозиторием даже без сети, а сама
 * привязка переживает перезагрузку. Плюс дублируем на сервер (`/api/github/links`)
 * — там она переживает чистку браузера и удаляется вместе с отключением GitHub.
 * Токен здесь не хранится никогда.
 */

export interface ProjectGithubLink {
  repo: string;
  branch: string;
}

/** Префикс ключа localStorage: проект → репозиторий. */
export const PROJECT_GITHUB_LINK_PREFIX = "codesage:github-link:";
const DEFAULT_BRANCH = "main";

function linkKey(sessionId: string): string {
  return `${PROJECT_GITHUB_LINK_PREFIX}${sessionId}`;
}

/** Ссылка на localStorage: в SSR и приватном режиме его может не быть. */
function storage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function toLink(raw: unknown): ProjectGithubLink | null {
  if (typeof raw !== "object" || raw === null) return null;

  const source = raw as { repo?: unknown; branch?: unknown };
  const repo = typeof source.repo === "string" ? source.repo.trim() : "";
  if (repo.length === 0) return null;

  const branch = typeof source.branch === "string" && source.branch.trim().length > 0
    ? source.branch.trim()
    : DEFAULT_BRANCH;

  return { repo, branch };
}

/** Локальная привязка проекта или `null`, если не привязан. */
export function readProjectGithubLink(sessionId: string): ProjectGithubLink | null {
  const store = storage();
  if (!store) return null;

  try {
    const raw = store.getItem(linkKey(sessionId));
    return raw ? toLink(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function writeProjectGithubLink(sessionId: string, link: ProjectGithubLink): void {
  const store = storage();
  if (!store) return;

  try {
    store.setItem(linkKey(sessionId), JSON.stringify(link));
  } catch {
    // Квота или приватный режим: серверная копия всё равно останется.
  }
}

export function clearProjectGithubLink(sessionId: string): void {
  const store = storage();
  if (!store) return;

  try {
    store.removeItem(linkKey(sessionId));
  } catch {
    // Ничего не поделать: запись перезапишется при следующей привязке.
  }
}

/** Привязки с сервера: `sessionId → repo+branch`. Ошибка — пустая карта. */
export async function fetchGithubLinks(): Promise<Record<string, ProjectGithubLink>> {
  try {
    const response = await fetch("/api/github/links", { cache: "no-store" });
    if (!response.ok) return {};

    const data = (await response.json()) as { links?: unknown };
    if (!Array.isArray(data.links)) return {};

    const result: Record<string, ProjectGithubLink> = {};
    for (const item of data.links) {
      if (typeof item !== "object" || item === null) continue;
      const source = item as { sessionId?: unknown; repo?: unknown; branch?: unknown };
      if (typeof source.sessionId !== "string") continue;

      const link = toLink(source);
      if (link) result[source.sessionId] = link;
    }

    return result;
  } catch {
    return {};
  }
}

/** Дублирует привязку на сервер: локальная копия остаётся главной в панели. */
export async function saveGithubLinkRemote(sessionId: string, link: ProjectGithubLink): Promise<boolean> {
  try {
    const response = await fetch("/api/github/links", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, repo: link.repo, branch: link.branch }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Снимает привязку на сервере (локальную чистит вызывающий). */
export async function deleteGithubLinkRemote(sessionId: string): Promise<boolean> {
  try {
    const params = new URLSearchParams({ sessionId });
    const response = await fetch(`/api/github/links?${params.toString()}`, { method: "DELETE" });
    return response.ok;
  } catch {
    return false;
  }
}

/** Событие «агент только что привязал проект к репозиторию» для панели «GitHub». */
export const PROJECT_GITHUB_LINK_EVENT = "codesage:github-link";

export interface ProjectGithubLinkEvent extends ProjectGithubLink {
  sessionId: string;
}

/**
 * Последняя привязка, о которой ещё не узнала панель: агент может сработать,
 * пока вкладка «Изменения» не открыта, и тогда событие некому поймать.
 */
let pendingLink: ProjectGithubLinkEvent | null = null;

/**
 * Агент создал репозиторий или отправил push: привязка сразу ложится в
 * localStorage проекта, дублируется на сервер и уходит событием в открытую
 * панель — репозиторий появляется в «Изменениях» в реальном времени, а не
 * после перезагрузки страницы.
 */
export function rememberProjectGithubLink(sessionId: string, link: ProjectGithubLink): void {
  const next: ProjectGithubLinkEvent = {
    sessionId,
    repo: link.repo.trim(),
    branch: link.branch.trim() || DEFAULT_BRANCH,
  };
  if (!next.sessionId || next.repo.length === 0) return;

  const clean: ProjectGithubLink = { repo: next.repo, branch: next.branch };
  writeProjectGithubLink(sessionId, clean);
  void saveGithubLinkRemote(sessionId, clean);
  pendingLink = next;

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<ProjectGithubLinkEvent>(PROJECT_GITHUB_LINK_EVENT, { detail: next }));
  }
}

/**
 * Привязка, которую панель пропустила (её не было на экране): отдаём один раз
 * и забываем — иначе она перетирала бы выбор пользователя при каждом монтаже.
 */
export function takePendingProjectGithubLink(sessionId: string): ProjectGithubLink | null {
  if (!pendingLink || pendingLink.sessionId !== sessionId) return null;

  const link: ProjectGithubLink = { repo: pendingLink.repo, branch: pendingLink.branch };
  pendingLink = null;
  return link;
}

/** Подписка панели на живые привязки от агента. Возвращает отписку. */
export function onProjectGithubLink(listener: (event: ProjectGithubLinkEvent) => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handler = (event: Event) => listener((event as CustomEvent<ProjectGithubLinkEvent>).detail);
  window.addEventListener(PROJECT_GITHUB_LINK_EVENT, handler);
  return () => window.removeEventListener(PROJECT_GITHUB_LINK_EVENT, handler);
}
