import { isIgnoredPath } from "@/lib/core/paths";
import { isWorkspaceFormatPath } from "@/lib/core/formats";

/**
 * GitHub-репозиторий: разбор ссылки, отбор файлов и лимиты push.
 *
 * Модуль чистый (без сети, Node и DOM API): им пользуются и серверный клиент
 * GitHub (`lib/server/github.ts`), и панель в браузере, поэтому правила путей и
 * лимиты не расходятся между ними. Токен здесь не живёт никогда: PAT хранится в
 * KV на сервере и читается только серверными модулями.
 */

/** Максимум файлов в одном push: дальше GitHub API и лимит тела запроса. */
export const MAX_PUSH_FILES = 400;
/** Максимум суммарного текста за один push (байты): ~1,5 МБ. */
export const MAX_PUSH_BYTES = 1_500_000;
/** Максимальная длина пути: длинные пути ломают дерево GitHub. */
export const MAX_PUSH_PATH_CHARS = 240;
/** Имя нового репозитория: GitHub ограничивает 100 символами. */
export const MAX_REPO_NAME_CHARS = 100;
/** Описание репозитория: GitHub режет поле на 350 символах. */
export const MAX_REPO_DESCRIPTION_CHARS = 350;
/** Границы PAT: `ghp_…` и `github_pat_…` длиннее 20 символов. */
export const GITHUB_TOKEN_MIN = 20;
export const GITHUB_TOKEN_MAX = 255;

/** `owner/repo` и имена веток: только латиница, цифры и безопасные знаки. */
const REPO_PART = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const BRANCH_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/;
/** Секреты в чужой репозиторий не уходят никогда: `.env`, `.env.local`, … */
const SECRET_FILE = /(^|\/)\.env(\.[^/]*)?$/;
const TOKEN_SHAPE = /^[A-Za-z0-9_]+$/;
/** Файлы workflow: GitHub не принимает их без scope `workflow` у токена. */
const WORKFLOW_FILE = /^\.github\/workflows\/[^/]+\.ya?ml$/i;

export interface RepoRef {
  owner: string;
  repo: string;
}

/**
 * Ссылка на репозиторий из поля ввода: `owner/repo`, `https://github.com/owner/repo`,
 * `github.com/owner/repo.git`, `git@github.com:owner/repo.git`. Всё остальное —
 * `null`: угадывать по «похоже на репозиторий» опаснее, чем попросить точный адрес.
 */
export function parseRepoRef(input: string): RepoRef | null {
  const raw = input.trim();
  if (!raw) return null;

  let candidate = raw;
  const ssh = /^git@github\.com:([^/]+)\/(.+)$/i.exec(raw);

  if (ssh) {
    candidate = `${ssh[1]}/${ssh[2]}`;
  } else {
    candidate = candidate.replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/^github\.com\//i, "");
  }

  candidate = candidate.replace(/\.git$/i, "").replace(/\/+$/, "");

  const parts = candidate.split("/");
  if (parts.length !== 2) return null;

  const [owner, repo] = parts;
  if (!REPO_PART.test(owner) || !REPO_PART.test(repo)) return null;

  return { owner, repo };
}

/** Ссылка на репозиторий для интерфейса: `https://github.com/owner/repo`. */
export function repoHtmlUrl(ref: RepoRef): string {
  return `https://github.com/${ref.owner}/${ref.repo}`;
}

/**
 * Имя нового репозитория: те же правила, что у части `owner/repo`, — латиница,
 * цифры, точка, дефис и подчёркивание. `.git` на конце отбрасываем: его часто
 * копируют вместе со ссылкой. Всё остальное — `null`, а не «попробуем как есть».
 */
export function normalizeRepoName(raw: string): string | null {
  const name = raw.trim().replace(/\.git$/i, "");
  if (!name || name.length > MAX_REPO_NAME_CHARS) return null;

  return REPO_PART.test(name) ? name : null;
}

/** Файл лежит в `.github/workflows`: для push нужен scope `workflow`. */
export function isWorkflowFilePath(raw: string): boolean {
  const path = cleanPath(raw);
  return path !== null && WORKFLOW_FILE.test(path);
}

/**
 * Имя ветки из поля ввода: без `refs/heads/`, без пробелов; пустое — `fallback`
 * (по умолчанию `main`). Те же правила, что у локального `GitEngine`, чтобы
 * ветка песочницы и ветка репозитория назывались одинаково.
 */
export function normalizeBranch(raw: string, fallback = "main"): string | null {
  const name = raw.trim().replace(/^refs\/heads\//, "") || fallback;
  if (!name || !BRANCH_NAME.test(name)) return null;
  if (name.toUpperCase() === "HEAD") return null;
  if (name.includes("..") || name.endsWith(".") || name.endsWith("/") || name.endsWith(".lock")) {
    return null;
  }
  return name;
}

/** Путь безопасен для записи в репозиторий: относительный, без `..` и секретов. */
function cleanPath(raw: string): string | null {
  const path = raw.trim().replace(/\\/g, "/");
  if (!path || path.length > MAX_PUSH_PATH_CHARS) return null;
  if (path.startsWith("/") || path.endsWith("/")) return null;

  const segments = path.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) return null;

  return path;
}

/**
 * Файл можно отправить в репозиторий или забрать из него: формат воркспейса
 * (текст, который умеет держать песочница), не служебный каталог и не секрет.
 */
export function isPushablePath(raw: string): boolean {
  const path = cleanPath(raw);
  if (!path) return false;
  if (SECRET_FILE.test(path.toLowerCase())) return false;
  if (isIgnoredPath(path)) return false;

  return isWorkspaceFormatPath(path);
}

/** Токен из формы: без пробелов и только из символов PAT. */
export function isValidGithubToken(raw: string): boolean {
  const token = raw.trim();
  if (token.length < GITHUB_TOKEN_MIN || token.length > GITHUB_TOKEN_MAX) return false;
  return TOKEN_SHAPE.test(token);
}

export interface PushFile {
  path: string;
  content: string;
}

export interface PushMeasure {
  files: number;
  bytes: number;
}

/** Объём push: сколько файлов и байт текста уходит в репозиторий. */
export function measurePush(files: readonly PushFile[]): PushMeasure {
  let bytes = 0;

  for (const file of files) {
    bytes += new TextEncoder().encode(file.content).length;
  }

  return { files: files.length, bytes };
}

/**
 * Проверка лимитов до запроса: сообщение для человека или `null`, если всё
 * влезает. Лимит — страховка serverless-функции (тело запроса и память), а не
 * ограничение продукта: большой проект отправляют по частям.
 */
export function pushLimitError(files: readonly PushFile[]): string | null {
  const { files: count, bytes } = measurePush(files);

  if (count === 0) return "Нечего отправлять: в проекте нет файлов.";
  if (count > MAX_PUSH_FILES) {
    return `Слишком много файлов для одного push: ${count} (лимит ${MAX_PUSH_FILES}).`;
  }
  if (bytes > MAX_PUSH_BYTES) {
    const kb = Math.round(bytes / 1024);
    const limitKb = Math.round(MAX_PUSH_BYTES / 1024);
    return `Проект слишком большой для одного push: ${kb} КБ (лимит ${limitKb} КБ).`;
  }

  return null;
}

/**
 * Приводит список файлов от клиента к тому, что реально уйдёт в GitHub:
 * отбрасывает служебное и секреты, убирает дубли по пути (последний выигрывает).
 * Лимиты проверяет `pushLimitError` выше по стеку.
 */
export function sanitizePushFiles(files: readonly PushFile[]): PushFile[] {
  const byPath = new Map<string, string>();

  for (const file of files) {
    if (typeof file?.path !== "string" || typeof file?.content !== "string") continue;
    if (!isPushablePath(file.path)) continue;
    byPath.set(file.path.replace(/\\/g, "/").trim(), file.content);
  }

  return [...byPath.entries()].map(([path, content]) => ({ path, content }));
}

/** Коммит-сообщение по умолчанию: пустое поле — не ошибка. */
export const DEFAULT_PUSH_MESSAGE = "Правки из CodeSage";
