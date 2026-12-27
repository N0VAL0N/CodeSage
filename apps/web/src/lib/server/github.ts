import { NextResponse } from "next/server";

import {
  GITHUB_TOKEN_MAX,
  MAX_PUSH_FILES,
  DEFAULT_PUSH_MESSAGE,
  isPushablePath,
  isValidGithubToken,
  normalizeBranch,
  parseRepoRef,
  pushLimitError,
  repoHtmlUrl,
  sanitizePushFiles,
  type PushFile,
  type RepoRef,
} from "@/lib/github/repo";
import { getKv } from "@/lib/server/kv";

/**
 * GitHub-мост: PAT в KV и push/pull через Git Data API.
 *
 * Почему не isomorphic-git в браузере: GitHub не отдаёт CORS для git-протокола,
 * а токен в клиентском бандле — это утечка доступа ко всем репозиториям
 * пользователя. Поэтому файлы уходят на наш сервер, а он говорит с
 * `api.github.com` обычным `fetch`: ни новой зависимости, ни токена в браузере.
 *
 * Токен живёт в KV под ключом пользователя (`codesage:github:<userId>`) и
 * никогда не возвращается клиенту — наружу отдаём только логин.
 */

/** Машинные коды ошибок: роут маппит их в HTTP-статусы, UI — в тексты. */
export type GithubErrorCode =
  | "not_connected"
  | "bad_token"
  | "bad_repo"
  | "bad_branch"
  | "bad_files"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "too_big"
  | "github";

export class GithubError extends Error {
  readonly code: GithubErrorCode;

  constructor(code: GithubErrorCode, message: string) {
    super(message);
    this.name = "GithubError";
    this.code = code;
  }
}

/**
 * Код ошибки → HTTP-статус. `unauthorized` — это отказ GitHub по токену, а не
 * «нужен вход в аккаунт»: 401 занят сессией, поэтому здесь 424, иначе клиент
 * решил бы, что пользователь вышел.
 */
const STATUS_BY_CODE: Record<GithubErrorCode, number> = {
  not_connected: 409,
  bad_token: 400,
  bad_repo: 400,
  bad_branch: 400,
  bad_files: 400,
  unauthorized: 424,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  too_big: 413,
  github: 502,
};

/** Ошибка моста → HTTP-ответ: код остаётся в теле, чтобы UI показал текст. */
export function githubErrorResponse(error: unknown): NextResponse {
  if (error instanceof GithubError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: STATUS_BY_CODE[error.code] },
    );
  }

  console.error("[GitHub]", error);
  return NextResponse.json({ error: "GitHub-мост недоступен: попробуйте позже" }, { status: 502 });
}

const API = "https://api.github.com";
const API_VERSION = "2022-11-28";
const TOKEN_KEY_PREFIX = "codesage:github:";
/** Файлов в одной пачке параллельных запросов к GitHub: бережём сокеты и лимит API. */
const BLOB_CHUNK = 8;
/** Сколько символов коммит-сообщения принимаем: GitHub режет длинные сообщения. */
const MAX_MESSAGE_CHARS = 500;

interface StoredConnection {
  token: string;
  login: string;
  connectedAt: string;
}

export interface GithubStatus {
  connected: boolean;
  login: string | null;
}

function tokenKey(userId: string): string {
  return `${TOKEN_KEY_PREFIX}${userId}`;
}

async function readConnection(userId: string): Promise<StoredConnection | null> {
  const raw = await getKv().get(tokenKey(userId));
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<StoredConnection>;
    if (typeof parsed.token !== "string" || parsed.token.length === 0) return null;

    return {
      token: parsed.token,
      login: typeof parsed.login === "string" ? parsed.login : "",
      connectedAt: typeof parsed.connectedAt === "string" ? parsed.connectedAt : "",
    };
  } catch {
    // Битая запись в KV — то же, что отсутствие подключения.
    return null;
  }
}

/** Подключён ли GitHub у пользователя: наружу уходит только логин, не токен. */
export async function getGithubStatus(userId: string): Promise<GithubStatus> {
  const connection = await readConnection(userId);
  return { connected: Boolean(connection), login: connection?.login || null };
}

interface ApiResult {
  status: number;
  data: Record<string, unknown> | null;
  message: string;
}

function requestHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": API_VERSION,
    "User-Agent": "CodeSage",
    "Content-Type": "application/json",
  };
}

/** Один вызов GitHub API: без исключений на HTTP-статусах, ошибки решают вызывающие. */
async function call(
  token: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<ApiResult> {
  const response = await fetch(`${API}${path}`, {
    method: init.method ?? "GET",
    headers: requestHeaders(token),
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });

  let data: Record<string, unknown> | null = null;
  let message = "";

  try {
    const parsed: unknown = await response.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      data = parsed as Record<string, unknown>;
      if (typeof data.message === "string") message = data.message;
    }
  } catch {
    // 204 и не-JSON ответы — не ошибка сами по себе.
  }

  return { status: response.status, data, message };
}

/** HTTP-статус GitHub → понятная ошибка с кодом для роута. */
function fail(action: string, result: ApiResult): GithubError {
  if (result.status === 401) {
    return new GithubError(
      "unauthorized",
      "GitHub отклонил токен: он истёк или отозван. Отключите доступ и вставьте новый PAT.",
    );
  }
  if (result.status === 403) {
    return new GithubError(
      "forbidden",
      `GitHub не разрешил ${action}: у токена нет прав на запись в репозиторий (нужен scope repo) или исчерпан лимит запросов.`,
    );
  }
  if (result.status === 404) {
    return new GithubError(
      "not_found",
      `Репозиторий не найден или недоступен токену (${action}). Проверьте owner/repo и права PAT.`,
    );
  }
  if (result.status === 422) {
    return new GithubError("conflict", `GitHub отклонил данные (${action}): ${result.message || "422"}.`);
  }

  return new GithubError("github", `GitHub ответил HTTP ${result.status} (${action}).`);
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

function shaOf(result: ApiResult): string {
  return typeof result.data?.sha === "string" ? result.data.sha : "";
}

function refSha(result: ApiResult): string {
  const object = result.data?.object;
  if (object && typeof object === "object" && typeof (object as { sha?: unknown }).sha === "string") {
    return (object as { sha: string }).sha;
  }
  return "";
}

async function requireConnection(userId: string): Promise<StoredConnection> {
  const connection = await readConnection(userId);
  if (!connection) {
    throw new GithubError(
      "not_connected",
      "GitHub не подключён: вставьте токен в разделе «GitHub» на вкладке «Изменения».",
    );
  }
  return connection;
}

/**
 * Подключает GitHub: проверяет токен запросом `GET /user` и запоминает его в KV
 * вместе с логином. Токен в ответ не возвращается — клиент знает только логин.
 */
export async function connectGithub(userId: string, rawToken: string): Promise<{ login: string }> {
  const token = rawToken.trim();
  if (!isValidGithubToken(token)) {
    throw new GithubError(
      "bad_token",
      `Это не похоже на токен GitHub: нужен PAT вида ghp_… или github_pat_… длиной до ${GITHUB_TOKEN_MAX} символов.`,
    );
  }

  const whoami = await call(token, "/user");
  if (whoami.status !== 200) {
    throw whoami.status === 401
      ? new GithubError("unauthorized", "GitHub отклонил токен: проверьте, что он скопирован целиком и не истёк.")
      : fail("проверка токена", whoami);
  }

  const login = typeof whoami.data?.login === "string" ? whoami.data.login : "";
  if (!login) {
    throw new GithubError("github", "GitHub не вернул имя пользователя: токен не подошёл.");
  }

  const connection: StoredConnection = { token, login, connectedAt: new Date().toISOString() };
  await getKv().set(tokenKey(userId), JSON.stringify(connection));

  return { login };
}

/** Отключает GitHub: токен удаляется из KV и больше не используется. */
export async function disconnectGithub(userId: string): Promise<void> {
  await getKv().del(tokenKey(userId));
}

/** Проверяет адрес и ветку до сети: ошибки ввода понятнее, чем 404 от GitHub. */
function requireRef(input: { repo: string; branch?: string; allowDefault?: boolean }): {
  ref: RepoRef;
  branch: string | null;
} {
  const ref = parseRepoRef(input.repo);
  if (!ref) {
    throw new GithubError("bad_repo", "Адрес репозитория — owner/repo или ссылка https://github.com/owner/repo.");
  }

  const raw = (input.branch ?? "").trim();
  if (input.allowDefault && raw === "") return { ref, branch: null };

  const branch = normalizeBranch(raw);
  if (!branch) {
    throw new GithubError("bad_branch", "Некорректное имя ветки: буквы, цифры, точка, дефис, подчёркивание и слэш.");
  }

  return { ref, branch };
}

export interface PushInput {
  repo: string;
  branch: string;
  message: string;
  files: PushFile[];
}

export interface PushResult {
  owner: string;
  repo: string;
  branch: string;
  commitSha: string;
  commitUrl: string;
  repoUrl: string;
  files: number;
  /** true — ветка создана этим push, false — обновлена существующая. */
  created: boolean;
}

/**
 * Push: снимок файлов песочницы становится одним коммитом в ветке.
 *
 * Используется Git Data API (blob → tree → commit → ref), а не `git push`:
 * в serverless нет рабочего дерева, зато есть HTTP. Дерево собирается без
 * `base_tree`, поэтому коммит — точный снимок проекта: удалённые локально файлы
 * исчезают и в репозитории. Перемотка только быстрая (`force: false`): если
 * ветка ушла вперёд, человек видит конфликт и сначала делает pull.
 */
export async function pushToGithub(userId: string, input: PushInput): Promise<PushResult> {
  const connection = await requireConnection(userId);
  const { ref, branch } = requireRef({ repo: input.repo, branch: input.branch });
  if (!branch) throw new GithubError("bad_branch", "Укажите ветку для push.");

  const message = (input.message.trim() || DEFAULT_PUSH_MESSAGE).slice(0, MAX_MESSAGE_CHARS);
  const files = sanitizePushFiles(Array.isArray(input.files) ? input.files : []);
  const limit = pushLimitError(files);
  if (limit) throw new GithubError(limit.includes("Нечего отправлять") ? "bad_files" : "too_big", limit);

  const token = connection.token;
  const repoPath = `/repos/${ref.owner}/${ref.repo}`;

  const meta = await call(token, repoPath);
  if (meta.status !== 200) throw fail("проверка репозитория", meta);

  const permissions = meta.data?.permissions as { push?: boolean } | undefined;
  if (permissions && permissions.push === false) {
    throw new GithubError("forbidden", "Токен не может писать в этот репозиторий: у PAT нет прав на запись.");
  }

  const defaultBranch = typeof meta.data?.default_branch === "string" ? meta.data.default_branch : "main";
  const refPath = `${repoPath}/git/ref/heads/${encodeURIComponent(branch)}`;
  const existing = await call(token, refPath);

  if (existing.status !== 200 && existing.status !== 404) throw fail("чтение ветки", existing);

  let parentSha: string | null = existing.status === 200 ? refSha(existing) || null : null;
  if (existing.status === 404) {
    // Новая ветка: базой берём ветку по умолчанию, чтобы история не начиналась с нуля.
    const base = await call(token, `${repoPath}/git/ref/heads/${encodeURIComponent(defaultBranch)}`);
    parentSha = base.status === 200 ? refSha(base) || null : null;
  }

  const blobs: { path: string; sha: string }[] = [];
  for (const chunk of chunks(files, BLOB_CHUNK)) {
    const created = await Promise.all(
      chunk.map(async (file) => {
        const blob = await call(token, `${repoPath}/git/blobs`, {
          method: "POST",
          body: { content: file.content, encoding: "utf-8" },
        });
        if (blob.status !== 201) throw fail(`создание файла ${file.path}`, blob);

        const sha = shaOf(blob);
        if (!sha) throw new GithubError("github", `GitHub не вернул sha для ${file.path}.`);
        return { path: file.path, sha };
      }),
    );
    blobs.push(...created);
  }

  const tree = await call(token, `${repoPath}/git/trees`, {
    method: "POST",
    body: { tree: blobs.map((blob) => ({ path: blob.path, mode: "100644", type: "blob", sha: blob.sha })) },
  });
  if (tree.status !== 201) throw fail("сборка дерева файлов", tree);

  const treeSha = shaOf(tree);
  if (!treeSha) throw new GithubError("github", "GitHub не вернул sha дерева.");

  const commit = await call(token, `${repoPath}/git/commits`, {
    method: "POST",
    body: { message, tree: treeSha, parents: parentSha ? [parentSha] : [] },
  });
  if (commit.status !== 201) throw fail("создание коммита", commit);

  const commitSha = shaOf(commit);
  if (!commitSha) throw new GithubError("github", "GitHub не вернул sha коммита.");

  if (existing.status === 200) {
    const updated = await call(token, refPath, { method: "PATCH", body: { sha: commitSha, force: false } });
    if (updated.status === 422) {
      throw new GithubError("conflict", "Ветка в репозитории ушла вперёд: сначала сделайте pull, потом push.");
    }
    if (updated.status !== 200) throw fail("обновление ветки", updated);
  } else {
    const createdRef = await call(token, `${repoPath}/git/refs`, {
      method: "POST",
      body: { ref: `refs/heads/${branch}`, sha: commitSha },
    });
    if (createdRef.status !== 201) throw fail("создание ветки", createdRef);
  }

  return {
    owner: ref.owner,
    repo: ref.repo,
    branch,
    commitSha,
    commitUrl: `${repoHtmlUrl(ref)}/commit/${commitSha}`,
    repoUrl: repoHtmlUrl(ref),
    files: files.length,
    created: existing.status !== 200,
  };
}

export interface PullInput {
  repo: string;
  branch: string;
}

export interface PullResult {
  owner: string;
  repo: string;
  branch: string;
  commitSha: string;
  files: PushFile[];
  /** Файлы, которые не забрали: бинарь или формат вне песочницы. */
  skipped: number;
}

/**
 * Pull: файлы ветки репозитория для песочницы.
 *
 * Берём только текст форматов воркспейса (`isPushablePath`): бинарь, картинки и
 * секреты в memfs не переносим. Пустая ветка — не ошибка, а «нечего забирать».
 * Пустое поле ветки означает ветку по умолчанию репозитория.
 */
export async function pullFromGithub(userId: string, input: PullInput): Promise<PullResult> {
  const connection = await requireConnection(userId);
  const { ref, branch } = requireRef({ repo: input.repo, branch: input.branch, allowDefault: true });

  const token = connection.token;
  const repoPath = `/repos/${ref.owner}/${ref.repo}`;

  const meta = await call(token, repoPath);
  if (meta.status !== 200) throw fail("проверка репозитория", meta);

  const defaultBranch = typeof meta.data?.default_branch === "string" ? meta.data.default_branch : "main";
  const target = branch ?? defaultBranch;

  const head = await call(token, `${repoPath}/git/ref/heads/${encodeURIComponent(target)}`);
  if (head.status === 404) {
    throw new GithubError("not_found", `Ветка ${target} не найдена в ${ref.owner}/${ref.repo}.`);
  }
  if (head.status !== 200) throw fail("чтение ветки", head);

  const tree = await call(token, `${repoPath}/git/trees/${encodeURIComponent(target)}?recursive=1`);
  if (tree.status !== 200) throw fail("чтение файлов ветки", tree);
  if (tree.data?.truncated === true) {
    throw new GithubError("too_big", "GitHub вернул неполное дерево: репозиторий слишком большой для импорта.");
  }

  const entries = Array.isArray(tree.data?.tree) ? (tree.data.tree as unknown[]) : [];
  const blobs = entries
    .map((entry) => entry as { path?: unknown; type?: unknown; sha?: unknown })
    .filter(
      (entry): entry is { path: string; sha: string } =>
        entry.type === "blob" &&
        typeof entry.path === "string" &&
        typeof entry.sha === "string" &&
        isPushablePath(entry.path),
    );

  if (blobs.length > MAX_PUSH_FILES) {
    throw new GithubError("too_big", `В ветке ${blobs.length} файлов: импорт ограничен ${MAX_PUSH_FILES} файлами.`);
  }

  const files: PushFile[] = [];
  let skipped = 0;

  for (const chunk of chunks(blobs, BLOB_CHUNK)) {
    const loaded = await Promise.all(
      chunk.map(async (entry) => {
        const blob = await call(token, `${repoPath}/git/blobs/${entry.sha}`);
        if (blob.status !== 200) throw fail(`чтение файла ${entry.path}`, blob);

        const raw = typeof blob.data?.content === "string" ? blob.data.content : "";
        const content =
          blob.data?.encoding === "base64"
            ? Buffer.from(raw.replace(/\s+/g, ""), "base64").toString("utf8")
            : raw;

        // Бинарник в текстовой ФС песочницы смысла не имеет: считаем пропущенным.
        if (content.includes("\u0000")) {
          skipped += 1;
          return null;
        }

        return { path: entry.path, content };
      }),
    );

    for (const item of loaded) {
      if (item) files.push(item);
    }
  }

  const limit = files.length > 0 ? pushLimitError(files) : null;
  if (limit) throw new GithubError("too_big", limit);

  return {
    owner: ref.owner,
    repo: ref.repo,
    branch: target,
    commitSha: refSha(head),
    files,
    skipped,
  };
}
