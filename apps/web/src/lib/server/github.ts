import { NextResponse } from "next/server";

import {
  GITHUB_TOKEN_MAX,
  MAX_PUSH_FILES,
  MAX_REPO_DESCRIPTION_CHARS,
  DEFAULT_PUSH_MESSAGE,
  isPushablePath,
  isValidGithubToken,
  isWorkflowFilePath,
  normalizeBranch,
  normalizeRepoName,
  parseRepoRef,
  pushLimitError,
  repoHtmlUrl,
  sanitizePushFiles,
  type PushFile,
  type RepoRef,
} from "@/lib/github/repo";
import { isGithubOAuthConfigured } from "@/lib/server/github-oauth";
import { deleteGithubLinks } from "@/lib/server/github-links";
import { sealSecretValue, secretNameError, secretValueError } from "@/lib/server/github-secret";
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
  | "bad_name"
  | "bad_value"
  | "unauthorized"
  | "forbidden"
  | "workflow_scope"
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
  bad_name: 400,
  bad_value: 400,
  unauthorized: 424,
  forbidden: 403,
  workflow_scope: 403,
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

/** Чем выдан токен: вставлен вручную (PAT) или получен через OAuth App. */
export type GithubAuthSource = "pat" | "oauth";

interface StoredConnection {
  token: string;
  login: string;
  connectedAt: string;
  /** Источник токена: старые записи без поля считаем PAT. */
  source?: GithubAuthSource;
  /**
   * Права токена из `x-oauth-scopes` (классические PAT и OAuth). `null` — GitHub
   * не прислал заголовок (fine-grained PAT): тогда права проверяет сам GitHub.
   */
  scopes?: string[] | null;
}

export interface GithubStatus {
  connected: boolean;
  login: string | null;
  /** На сервере настроен OAuth App: панель может предложить вход кнопкой. */
  oauth: boolean;
  /** Чем подключён GitHub сейчас; `null` — не подключён. */
  auth: GithubAuthSource | null;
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
      source: parsed.source === "oauth" ? "oauth" : "pat",
      scopes: Array.isArray(parsed.scopes)
        ? parsed.scopes.filter((scope): scope is string => typeof scope === "string")
        : null,
    };
  } catch {
    // Битая запись в KV — то же, что отсутствие подключения.
    return null;
  }
}

/** Подключён ли GitHub у пользователя: наружу уходит только логин, не токен. */
export async function getGithubStatus(userId: string): Promise<GithubStatus> {
  const connection = await readConnection(userId);
  return {
    connected: Boolean(connection),
    login: connection?.login || null,
    oauth: isGithubOAuthConfigured(),
    auth: connection ? (connection.source ?? "pat") : null,
  };
}

interface ApiResult {
  status: number;
  data: Record<string, unknown> | null;
  message: string;
  /** `x-oauth-scopes` ответа: `null`, если заголовка нет (fine-grained PAT). */
  scopes: string[] | null;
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

  return { status: response.status, data, message, scopes: readScopes(response) };
}

/** Права токена из заголовка ответа: `null`, если GitHub его не прислал. */
function readScopes(response: Response): string[] | null {
  const header = response.headers.get("x-oauth-scopes");
  if (header === null) return null;

  return header
    .split(/[,\s]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);
}

interface ApiListResult {
  status: number;
  items: Record<string, unknown>[];
  message: string;
}

/**
 * Вызов, который отвечает массивом (`/user/repos`, `/actions/runs/.../artifacts`).
 * `call` такие ответы отбрасывает: там `data` — только объект.
 */
async function callList(
  token: string,
  path: string,
  init: { method?: string } = {},
): Promise<ApiListResult> {
  const response = await fetch(`${API}${path}`, {
    method: init.method ?? "GET",
    headers: requestHeaders(token),
    cache: "no-store",
  });

  let items: Record<string, unknown>[] = [];
  let message = "";

  try {
    const parsed: unknown = await response.json();
    if (Array.isArray(parsed)) {
      items = parsed.filter(
        (item): item is Record<string, unknown> => Boolean(item) && typeof item === "object",
      );
    } else if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      if (typeof record.message === "string") message = record.message;
    }
  } catch {
    // не-JSON ответ увидим по статусу
  }

  return { status: response.status, items, message };
}

/** Текст про нехватку права `workflow`: GitHub прячет его в `message` при 403/404. */
function isWorkflowScopeMessage(message: string): boolean {
  return /workflow/i.test(message) && /scope/i.test(message);
}

const WORKFLOW_SCOPE_HINT =
  "Токену GitHub не хватает права workflow: файлы .github/workflows/*.yml без него не отправить. " +
  "Пересоздайте PAT с правами repo и workflow (или переподключите GitHub кнопкой «Войти через GitHub») и повторите push.";

/** HTTP-статус GitHub → понятная ошибка с кодом для роута. */
function fail(action: string, result: { status: number; message: string }): GithubError {
  // Проверяем раньше 403/404: GitHub отдаёт то один, то другой статус, а причина
  // одна — у токена нет права workflow, и «репозиторий не найден» тут врёт.
  if (isWorkflowScopeMessage(result.message)) {
    return new GithubError("workflow_scope", WORKFLOW_SCOPE_HINT);
  }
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
 *
 * Один и тот же путь для PAT и для OAuth-токена: разница только в `source` и в
 * том, что OAuth сразу отдаёт список выданных прав.
 */
export async function connectGithub(
  userId: string,
  rawToken: string,
  options: { source?: GithubAuthSource; scopes?: string[] | null } = {},
): Promise<{ login: string }> {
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

  const connection: StoredConnection = {
    token,
    login,
    connectedAt: new Date().toISOString(),
    source: options.source ?? "pat",
    // Права из ответа GitHub важнее переданных: заголовок приходит именно на этот токен.
    scopes: whoami.scopes ?? options.scopes ?? null,
  };
  await getKv().set(tokenKey(userId), JSON.stringify(connection));

  return { login };
}

/**
 * Отключает GitHub: токен удаляется из KV, привязки проектов к репозиториям — из
 * БД. Без токена привязки бесполезны, а сбой БД не должен оставлять аккаунт
 * «подключённым»: токен уже удалён, ошибку только пишем в лог.
 */
export async function disconnectGithub(userId: string): Promise<void> {
  await getKv().del(tokenKey(userId));

  // Без DATABASE_URL привязок в БД и быть не может: не шумим ошибкой на каждом отключении.
  if (!process.env.DATABASE_URL) return;

  try {
    await deleteGithubLinks(userId);
  } catch (error: unknown) {
    console.error("[GitHub] не удалось удалить привязки проектов:", error);
  }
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

  // Права токена известны заранее (классические PAT и OAuth отдают x-oauth-scopes):
  // без workflow GitHub отклонит коммит с .github/workflows/*.yml уже после
  // загрузки всех blob-ов — лучше сказать это сразу и понятным текстом.
  const hasWorkflowFiles = files.some((file) => isWorkflowFilePath(file.path));
  if (hasWorkflowFiles && connection.scopes && !connection.scopes.includes("workflow")) {
    throw new GithubError("workflow_scope", WORKFLOW_SCOPE_HINT);
  }

  const meta = await call(token, repoPath);
  if (meta.status !== 200) throw fail("проверка репозитория", meta);

  const permissions = meta.data?.permissions as { push?: boolean } | undefined;
  if (permissions && permissions.push === false) {
    throw new GithubError("forbidden", "Токен не может писать в этот репозиторий: у PAT нет прав на запись.");
  }

  const defaultBranch = typeof meta.data?.default_branch === "string" ? meta.data.default_branch : "main";
  // Читать ветку и обновлять её — разные адреса в Git Data API: `GET
  // /git/ref/{ref}` (единственное число) и `PATCH /git/refs/{ref}` (множественное).
  // На `PATCH` по `ref` GitHub отвечает 404 «Not Found», и push падал с
  // «репозиторий не найден» уже после создания коммита. Не объединяй пути.
  const refGetPath = `${repoPath}/git/ref/heads/${encodeURIComponent(branch)}`;
  const refUpdatePath = `${repoPath}/git/refs/heads/${encodeURIComponent(branch)}`;
  const existing = await call(token, refGetPath);

  // Пустой репозиторий (только что созданный, без коммитов) отвечает 409
  // «Git Repository is empty» вместо 404 — это та же «ветки ещё нет».
  const emptyRepo = existing.status === 409 && /empty/i.test(existing.message);
  if (existing.status !== 200 && existing.status !== 404 && !emptyRepo) {
    throw fail("чтение ветки", existing);
  }

  let parentSha: string | null = existing.status === 200 ? refSha(existing) || null : null;
  if (existing.status === 404 || emptyRepo) {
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
    const updated = await call(token, refUpdatePath, { method: "PATCH", body: { sha: commitSha, force: false } });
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

export interface SecretInput {
  repo: string;
  name: string;
  value: string;
}

export interface SecretResult {
  repo: string;
  name: string;
  /** Идентификатор ключа GitHub, которым зашифровано значение. */
  keyId: string;
}

/**
 * Записывает секрет GitHub Actions (`BOT_TOKEN`, ключи API и т.п.).
 *
 * Значение шифруется на нашем сервере публичным ключом репозитория и уходит в
 * GitHub уже запечатанным: открытый текст не попадает ни в ответ, ни в KV, ни в
 * лог. Классический PAT или OAuth со scope `repo` даёт это право (отдельного
 * scope `secrets` у классических токенов нет); если прав заведомо не хватает,
 * говорим об этом до запроса к GitHub.
 */
export async function setGithubSecret(userId: string, input: SecretInput): Promise<SecretResult> {
  const connection = await requireConnection(userId);
  const ref = parseRepoRef(input.repo);
  if (!ref) {
    throw new GithubError("bad_repo", "Адрес репозитория — owner/repo или ссылка https://github.com/owner/repo.");
  }

  // GitHub хранит имена секретов в верхнем регистре: BOT_TOKEN и bot_token — один секрет.
  const name = input.name.trim().toUpperCase();
  const nameError = secretNameError(name);
  if (nameError) throw new GithubError("bad_name", nameError);
  const valueError = secretValueError(input.value);
  if (valueError) throw new GithubError("bad_value", valueError);

  if (connection.scopes && !connection.scopes.includes("repo")) {
    throw new GithubError(
      "forbidden",
      "Токену не хватает права repo: секреты Actions пишутся только с ним. Пересоздайте PAT со scope repo и workflow или войдите через GitHub заново.",
    );
  }

  const token = connection.token;
  const repoPath = `/repos/${ref.owner}/${ref.repo}`;

  const key = await call(token, `${repoPath}/actions/secrets/public-key`);
  if (key.status === 404) {
    throw new GithubError(
      "not_found",
      `Репозиторий ${ref.owner}/${ref.repo} не найден или токену он недоступен.`,
    );
  }
  if (key.status !== 200) throw fail("получение ключа секретов", key);

  const keyId = typeof key.data?.key_id === "string" ? key.data.key_id : "";
  const publicKey = typeof key.data?.key === "string" ? key.data.key : "";
  if (!keyId || !publicKey) throw new GithubError("github", "GitHub не вернул ключ для шифрования секрета.");

  const encrypted = sealSecretValue(input.value, publicKey);

  const saved = await call(token, `${repoPath}/actions/secrets/${encodeURIComponent(name)}`, {
    method: "PUT",
    body: { encrypted_value: encrypted, key_id: keyId },
  });
  if (saved.status === 403) {
    throw new GithubError(
      "forbidden",
      "GitHub не разрешил записать секрет: нужен PAT со scope repo (fine-grained — доступ «Secrets: Read and write»).",
    );
  }
  if (saved.status === 404) {
    throw new GithubError(
      "not_found",
      `Репозиторий ${ref.owner}/${ref.repo} не найден или секретам в нём нет доступа.`,
    );
  }
  if (saved.status !== 201 && saved.status !== 204) throw fail("запись секрета", saved);

  return { repo: `${ref.owner}/${ref.repo}`, name, keyId };
}

export interface CreateRepoInput {
  name: string;
  description?: string;
  private?: boolean;
}

export interface CreateRepoResult {
  fullName: string;
  url: string;
  defaultBranch: string;
  private: boolean;
}

/**
 * Создаёт репозиторий от имени подключённого аккаунта.
 *
 * `auto_init: true` — намеренно: GitHub сразу делает первый коммит и ветку по
 * умолчанию. Без него свежий репозиторий на чтение ветки отвечает 409 «Git
 * Repository is empty», и первый push выглядит как ошибка, а Pages и Actions до
 * первого коммита вообще не запускаются. Дерево push собирается без
 * `base_tree`, поэтому стартовый README заменяется точным снимком песочницы;
 * пустую историю push тоже понимает. Приватный по умолчанию: код пользователя
 * не должен стать публичным из-за забытой галочки.
 */
export async function createGithubRepo(
  userId: string,
  input: CreateRepoInput,
): Promise<CreateRepoResult> {
  const connection = await requireConnection(userId);
  const name = normalizeRepoName(input.name ?? "");
  if (!name) {
    throw new GithubError(
      "bad_repo",
      "Имя репозитория: латиница, цифры, точка, дефис и подчёркивание, до 100 символов (например, my-tg-bot).",
    );
  }

  const isPrivate = input.private !== false;
  const description = (input.description ?? "").trim().slice(0, MAX_REPO_DESCRIPTION_CHARS);

  const created = await call(connection.token, "/user/repos", {
    method: "POST",
    body: {
      name,
      description,
      private: isPrivate,
      auto_init: true,
      has_issues: true,
      has_wiki: false,
    },
  });

  if (created.status === 422) {
    // Занятое имя — не «неизвестно что делать»: у аккаунта уже может быть этот
    // репозиторий, тогда нужен push, а если имя занято чужим — подойдёт name-2.
    const suggestion = `${name}-2`;
    throw new GithubError(
      "conflict",
      `Репозиторий «${name}» не создан: имя уже занято или недопустимо (${created.message || "422"}). ` +
        `Если репозиторий уже твой — не создавай новый, вызывай github_push с repo: <логин>/${name}. ` +
        `Иначе возьми другое имя, например «${suggestion}», и повтори github_create_repo.`,
    );
  }
  if (created.status !== 201) throw fail("создание репозитория", created);

  const fullName =
    typeof created.data?.full_name === "string" ? created.data.full_name : `${connection.login}/${name}`;
  const url =
    typeof created.data?.html_url === "string" ? created.data.html_url : `https://github.com/${fullName}`;
  const defaultBranch =
    typeof created.data?.default_branch === "string" ? created.data.default_branch : "main";

  return { fullName, url, defaultBranch, private: isPrivate };
}

export interface PagesInput {
  repo: string;
  /** Пусто — режим GitHub Actions (deploy-pages), иначе раздача прямо из ветки. */
  branch?: string;
}

export interface PagesResult {
  url: string;
  created: boolean;
  buildType: "workflow" | "branch";
  branch: string | null;
}

function readPages(
  data: Record<string, unknown> | null,
  branch: string | null,
  created: boolean,
): PagesResult {
  const url = typeof data?.html_url === "string" ? data.html_url : "";
  if (!url) throw new GithubError("github", "GitHub не вернул адрес GitHub Pages.");

  const buildType = data?.build_type === "workflow" || !branch ? "workflow" : "branch";
  const source = data?.source as { branch?: unknown } | undefined;
  const sourceBranch = typeof source?.branch === "string" ? source.branch : branch;

  return { url, created, buildType, branch: buildType === "branch" ? sourceBranch : null };
}

/**
 * Включает GitHub Pages.
 *
 * Без `branch` — `build_type: "workflow"`: так работает шаблон «ТГ-бот:
 * мини-приложение», где страницу выкладывает `actions/deploy-pages`. С `branch`
 * GitHub раздаёт файлы ветки напрямую. Уже включённый Pages — не ошибка:
 * возвращаем его адрес.
 */
export async function enableGithubPages(userId: string, input: PagesInput): Promise<PagesResult> {
  const connection = await requireConnection(userId);
  const { ref, branch } = requireRef({
    repo: input.repo,
    branch: input.branch ?? "",
    allowDefault: true,
  });

  const token = connection.token;
  const repoPath = `/repos/${ref.owner}/${ref.repo}`;

  const current = await call(token, `${repoPath}/pages`);
  if (current.status === 200) return readPages(current.data, branch, false);
  if (current.status !== 404) throw fail("проверка GitHub Pages", current);

  const body = branch ? { source: { branch, path: "/" } } : { build_type: "workflow" };
  const created = await call(token, `${repoPath}/pages`, { method: "POST", body });

  if (created.status === 409) {
    // Страницу включили параллельно: читаем то, что уже есть.
    const again = await call(token, `${repoPath}/pages`);
    if (again.status === 200) return readPages(again.data, branch, false);
  }
  if (created.status === 422) {
    throw new GithubError(
      "conflict",
      `GitHub не включил Pages: ${created.message || "422"}. На бесплатном тарифе Pages доступны только публичным репозиториям.`,
    );
  }
  if (created.status !== 201) throw fail("включение GitHub Pages", created);

  return readPages(created.data, branch, true);
}

export interface RunArtifact {
  id: number;
  name: string;
  sizeBytes: number | null;
  expired: boolean;
  /** Наш роут-посредник: GitHub отдаёт файл только по токену. */
  downloadUrl: string;
}

export interface GithubRun {
  id: number;
  name: string;
  title: string;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
  branch: string;
  event: string;
  createdAt: string;
  artifacts: RunArtifact[];
}

export interface RunsResult {
  repoUrl: string;
  pagesUrl: string | null;
  runs: GithubRun[];
}

/** Сколько последних запусков отдаём: человеку и агенту нужен только свежий. */
const MAX_RUNS = 5;

function readRun(raw: unknown): GithubRun | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const id = typeof record.id === "number" ? record.id : 0;
  if (!id) return null;

  return {
    id,
    name: typeof record.name === "string" ? record.name : "workflow",
    title: typeof record.display_title === "string" ? record.display_title : "",
    status: typeof record.status === "string" ? record.status : "queued",
    conclusion: typeof record.conclusion === "string" ? record.conclusion : null,
    htmlUrl: typeof record.html_url === "string" ? record.html_url : "",
    branch: typeof record.head_branch === "string" ? record.head_branch : "",
    event: typeof record.event === "string" ? record.event : "",
    createdAt: typeof record.created_at === "string" ? record.created_at : "",
    artifacts: [],
  };
}

function artifactDownloadUrl(ref: RepoRef, runId: number, artifactId: number): string {
  const repo = encodeURIComponent(`${ref.owner}/${ref.repo}`);
  return `/api/github/artifact?repo=${repo}&run=${runId}&artifact=${artifactId}`;
}

async function readArtifacts(
  token: string,
  repoPath: string,
  runId: number,
  ref: RepoRef,
): Promise<RunArtifact[]> {
  const list = await callList(token, `${repoPath}/actions/runs/${runId}/artifacts`);
  if (list.status !== 200) return [];

  const result: RunArtifact[] = [];
  for (const item of list.items) {
    const id = typeof item.id === "number" ? item.id : 0;
    if (!id) continue;
    result.push({
      id,
      name: typeof item.name === "string" ? item.name : "artifact",
      sizeBytes: typeof item.size_in_bytes === "number" ? item.size_in_bytes : null,
      expired: item.expired === true,
      downloadUrl: artifactDownloadUrl(ref, runId, id),
    });
  }

  return result;
}

/**
 * Последние сборки GitHub Actions плюс адрес Pages и артефакты свежего запуска.
 *
 * Ничего не меняет: агент и панель узнают, собрался ли APK, и получают ссылку
 * на скачивание (её отдаёт наш роут, а не GitHub — токен остаётся на сервере).
 */
export async function getGithubRuns(
  userId: string,
  input: { repo: string; branch?: string },
): Promise<RunsResult> {
  const connection = await requireConnection(userId);
  const { ref, branch } = requireRef({
    repo: input.repo,
    branch: input.branch ?? "",
    allowDefault: true,
  });

  const token = connection.token;
  const repoPath = `/repos/${ref.owner}/${ref.repo}`;
  const query = `per_page=${MAX_RUNS}${branch ? `&branch=${encodeURIComponent(branch)}` : ""}`;

  const runs = await call(token, `${repoPath}/actions/runs?${query}`);
  if (runs.status !== 200) throw fail("чтение сборок GitHub Actions", runs);

  const rawRuns = Array.isArray(runs.data?.workflow_runs) ? (runs.data.workflow_runs as unknown[]) : [];
  const list: GithubRun[] = [];
  for (const raw of rawRuns.slice(0, MAX_RUNS)) {
    const run = readRun(raw);
    if (run) list.push(run);
  }

  if (list[0]) list[0].artifacts = await readArtifacts(token, repoPath, list[0].id, ref);

  const pages = await call(token, `${repoPath}/pages`);
  const pagesUrl =
    pages.status === 200 && typeof pages.data?.html_url === "string" ? pages.data.html_url : null;

  return { repoUrl: repoHtmlUrl(ref), pagesUrl, runs: list };
}

export interface GithubRepoSummary {
  fullName: string;
  url: string;
  defaultBranch: string;
  private: boolean;
  pushedAt: string | null;
}

/** Репозитории, куда у пользователя есть доступ: подсказка для поля «owner/repo». */
export async function listGithubRepos(userId: string): Promise<GithubRepoSummary[]> {
  const connection = await requireConnection(userId);
  const list = await callList(
    connection.token,
    "/user/repos?sort=pushed&per_page=50&affiliation=owner,collaborator",
  );
  if (list.status !== 200) throw fail("список репозиториев", list);

  const result: GithubRepoSummary[] = [];
  for (const item of list.items) {
    const fullName = typeof item.full_name === "string" ? item.full_name : "";
    if (!fullName) continue;
    result.push({
      fullName,
      url: typeof item.html_url === "string" ? item.html_url : `https://github.com/${fullName}`,
      defaultBranch: typeof item.default_branch === "string" ? item.default_branch : "main",
      private: item.private === true,
      pushedAt: typeof item.pushed_at === "string" ? item.pushed_at : null,
    });
  }

  return result;
}

export interface ArtifactDownload {
  filename: string;
  contentType: string;
  body: ReadableStream<Uint8Array> | null;
  sizeBytes: number | null;
}

/** Имя файла из имени артефакта: в заголовок ответа идёт только безопасный текст. */
function safeFilename(raw: string): string {
  return raw.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

/**
 * Скачивание артефакта сборки (APK приходит zip-ом `app-debug-apk`).
 *
 * GitHub отдаёт архив только с токеном, а токен в браузер не уходит: сервер
 * запрашивает архив и стримит его клиенту. Редирект на подписанный URL GitHub
 * проходит без Authorization — fetch снимает заголовок при смене хоста.
 */
export async function downloadGithubArtifact(
  userId: string,
  input: { repo: string; runId: number; artifactId?: number },
): Promise<ArtifactDownload> {
  const connection = await requireConnection(userId);
  const ref = parseRepoRef(input.repo);
  if (!ref) {
    throw new GithubError("bad_repo", "Адрес репозитория — owner/repo или ссылка https://github.com/owner/repo.");
  }
  if (!Number.isInteger(input.runId) || input.runId <= 0) {
    throw new GithubError("bad_repo", "Не указан номер запуска GitHub Actions.");
  }

  const token = connection.token;
  const repoPath = `/repos/${ref.owner}/${ref.repo}`;
  const list = await callList(token, `${repoPath}/actions/runs/${input.runId}/artifacts`);
  if (list.status !== 200) throw fail("список артефактов сборки", list);

  const withId = list.items.filter((item) => typeof item.id === "number");
  const chosen = input.artifactId
    ? withId.find((item) => item.id === input.artifactId)
    : (withId.find((item) => item.expired !== true) ?? withId[0]);

  if (!chosen) {
    throw new GithubError("not_found", "У этой сборки нет артефактов: возможно, она ещё идёт или упала.");
  }
  if (chosen.expired === true) {
    throw new GithubError(
      "not_found",
      "Артефакт истёк: GitHub хранит их ограниченное время — пересоберите проект.",
    );
  }

  const response = await fetch(`${API}${repoPath}/actions/artifacts/${chosen.id}/zip`, {
    headers: requestHeaders(token),
    redirect: "follow",
    cache: "no-store",
  });

  if (!response.ok) {
    let message = "";
    try {
      const parsed: unknown = await response.json();
      if (parsed && typeof parsed === "object" && typeof (parsed as { message?: unknown }).message === "string") {
        message = (parsed as { message: string }).message;
      }
    } catch {
      // не-JSON ответ увидим по статусу
    }
    throw fail("скачивание артефакта сборки", { status: response.status, message });
  }

  const name = typeof chosen.name === "string" ? chosen.name : "";
  const filename = `${safeFilename(name) || "artifact"}.zip`;
  const sizeBytes = typeof chosen.size_in_bytes === "number" ? chosen.size_in_bytes : null;

  return { filename, contentType: "application/zip", body: response.body, sizeBytes };
}
