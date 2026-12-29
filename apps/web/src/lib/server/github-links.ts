import { and, eq } from "drizzle-orm";

import { getDb } from "@/db";
import { githubLinks } from "@/db/schema";
import { normalizeBranch, parseRepoRef } from "@/lib/github/repo";

/**
 * Привязка проекта к репозиторию GitHub.
 *
 * Проект живёт в браузере (файлы и метаданные в localStorage), аккаунт — на
 * сервере, поэтому связка «проект → owner/repo + ветка» лежит в Postgres: она
 * переживает чистку localStorage и видна с другого устройства. Клиент держит ту
 * же привязку локально (`src/lib/client/github-links.ts`), чтобы форма в панели
 * «GitHub» открывалась заполненной без сети. Токен здесь не хранится — он в KV.
 */

export interface GithubLink {
  sessionId: string;
  repo: string;
  branch: string;
  updatedAt: string;
}

export interface GithubLinkValue {
  sessionId: string;
  repo: string;
  branch: string;
}

/** Сколько проектов может быть привязано к репозиториям: больше — уже не «недавние». */
const MAX_LINKS = 20;
/** Длина идентификатора сессии проекта (`crypto.randomUUID()` — 36 символов). */
const MAX_SESSION_CHARS = 120;
const DEFAULT_BRANCH = "main";

export type LinkInputResult =
  | { ok: true; value: GithubLinkValue }
  | { ok: false; error: string };

/**
 * Проверяет вход привязки до БД: адрес репозитория и ветка нормализуются теми
 * же правилами, что и у push (`normalizeBranch`, `parseRepoRef`).
 */
export function normalizeGithubLinkInput(input: {
  sessionId?: unknown;
  repo?: unknown;
  branch?: unknown;
}): LinkInputResult {
  const sessionId = typeof input.sessionId === "string" ? input.sessionId.trim() : "";
  if (sessionId.length === 0 || sessionId.length > MAX_SESSION_CHARS) {
    return { ok: false, error: "Не указан проект (sessionId)." };
  }

  const ref = parseRepoRef(typeof input.repo === "string" ? input.repo : "");
  if (!ref) {
    return { ok: false, error: "Репозиторий — owner/repo или ссылка https://github.com/owner/repo." };
  }

  const rawBranch = typeof input.branch === "string" ? input.branch.trim() : "";
  const branch = rawBranch === "" ? DEFAULT_BRANCH : normalizeBranch(rawBranch);
  if (!branch) {
    return { ok: false, error: "Некорректное имя ветки: буквы, цифры, точка, дефис, подчёркивание и слэш." };
  }

  return { ok: true, value: { sessionId, repo: `${ref.owner}/${ref.repo}`, branch } };
}

function toLink(row: {
  sessionId: string;
  repo: string;
  branch: string;
  updatedAt: Date | string;
}): GithubLink {
  return {
    sessionId: row.sessionId,
    repo: row.repo,
    branch: row.branch || DEFAULT_BRANCH,
    updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : row.updatedAt.toISOString(),
  };
}

/** Привязки пользователя, свежие сверху. */
export async function listGithubLinks(userId: string): Promise<GithubLink[]> {
  const rows = await getDb()
    .select()
    .from(githubLinks)
    .where(eq(githubLinks.userId, userId))
    .limit(MAX_LINKS);

  return rows.map(toLink).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** Создаёт или обновляет привязку проекта (одна привязка на проект). */
export async function saveGithubLink(userId: string, value: GithubLinkValue): Promise<GithubLink> {
  const now = new Date();
  const [row] = await getDb()
    .insert(githubLinks)
    .values({
      userId,
      sessionId: value.sessionId,
      repo: value.repo,
      branch: value.branch,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [githubLinks.userId, githubLinks.sessionId],
      set: { repo: value.repo, branch: value.branch, updatedAt: now },
    })
    .returning();

  return row ? toLink(row) : { ...value, updatedAt: now.toISOString() };
}

/** Привязка конкретного проекта: одна привязка на проект, иначе `null`. */
export async function findGithubLink(userId: string, sessionId: string): Promise<GithubLink | null> {
  const [row] = await getDb()
    .select()
    .from(githubLinks)
    .where(and(eq(githubLinks.userId, userId), eq(githubLinks.sessionId, sessionId)))
    .limit(1);

  return row ? toLink(row) : null;
}

/** Отвязывает проект от репозитория (сам репозиторий и файлы не трогает). */
export async function deleteGithubLink(userId: string, sessionId: string): Promise<void> {
  await getDb()
    .delete(githubLinks)
    .where(and(eq(githubLinks.userId, userId), eq(githubLinks.sessionId, sessionId)));
}

/** Удаляет все привязки пользователя: вызывается при отключении GitHub. */
export async function deleteGithubLinks(userId: string): Promise<void> {
  await getDb().delete(githubLinks).where(eq(githubLinks.userId, userId));
}
