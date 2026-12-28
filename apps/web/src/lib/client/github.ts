import type { PushFile } from "@/lib/github/repo";

/**
 * GitHub в браузере: только запросы к нашим роутам.
 *
 * Токен в этом модуле не появляется даже транзитом: он уходит в `/api/github/
 * connection` один раз (POST) и дальше живёт в KV на сервере. Push и pull идут
 * через серверный мост, поэтому CORS git-протокола и утечка PAT в бандл
 * исключены по построению.
 */

export interface GithubConnection {
  state: "connected" | "disconnected" | "guest" | "error";
  login: string | null;
  /** На сервере настроен OAuth App: можно войти кнопкой, а не вставкой PAT. */
  oauth: boolean;
  /** Чем подключён GitHub: OAuth-токеном или вставленным PAT. */
  auth: "oauth" | "pat" | null;
  error: string | null;
}

export async function fetchGithubConnection(): Promise<GithubConnection> {
  try {
    const response = await fetch("/api/github/connection", { cache: "no-store" });
    if (response.status === 401) return { state: "guest", login: null, oauth: false, auth: null, error: null };

    const data = (await response.json()) as {
      connected?: boolean;
      login?: string | null;
      oauth?: boolean;
      auth?: "oauth" | "pat" | null;
      error?: string;
    };
    if (!response.ok) {
      return {
        state: "error",
        login: null,
        oauth: false,
        auth: null,
        error: data.error ?? "Не удалось проверить подключение GitHub.",
      };
    }

    return {
      state: data.connected ? "connected" : "disconnected",
      login: data.login ?? null,
      oauth: data.oauth === true,
      auth: data.connected ? (data.auth ?? "pat") : null,
      error: null,
    };
  } catch {
    return { state: "error", login: null, oauth: false, auth: null, error: "Сеть недоступна: проверьте соединение." };
  }
}

/** Куда ведёт вход кнопкой: роут сам уводит на страницу согласия GitHub. */
export const GITHUB_OAUTH_START_URL = "/api/github/oauth/start";
/** Cookie с ошибкой последнего OAuth-входа (её ставит callback, читает панель). */
export const GITHUB_OAUTH_ERROR_COOKIE = "codesage_github_oauth_error";

/**
 * Забирает и сразу удаляет сообщение об ошибке OAuth-входа. Callback кладёт его
 * в обычную cookie: панель показывает текст один раз, а не «ничего не произошло».
 */
export function consumeGithubOAuthError(): string | null {
  if (typeof document === "undefined") return null;

  const prefix = `${GITHUB_OAUTH_ERROR_COOKIE}=`;
  const found = document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
  if (!found) return null;

  document.cookie = `${GITHUB_OAUTH_ERROR_COOKIE}=; path=/; max-age=0; samesite=lax`;
  const raw = found.slice(prefix.length);
  try {
    return decodeURIComponent(raw) || null;
  } catch {
    return raw || null;
  }
}

export interface ConnectOutcome {
  ok: boolean;
  login?: string;
  error?: string;
}

export async function connectGithubToken(token: string): Promise<ConnectOutcome> {
  try {
    const response = await fetch("/api/github/connection", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });

    const data = (await response.json()) as { login?: string; error?: string };
    if (!response.ok || !data.login) {
      return { ok: false, error: data.error ?? "GitHub не принял токен." };
    }

    return { ok: true, login: data.login };
  } catch {
    return { ok: false, error: "Сеть недоступна: проверьте соединение." };
  }
}

export async function disconnectGithubToken(): Promise<boolean> {
  try {
    const response = await fetch("/api/github/connection", { method: "DELETE" });
    return response.ok;
  } catch {
    return false;
  }
}

export interface PushOutcome {
  ok: boolean;
  commitSha?: string;
  commitUrl?: string;
  branch?: string;
  files?: number;
  created?: boolean;
  error?: string;
}

export async function pushProjectToGithub(input: {
  repo: string;
  branch: string;
  message: string;
  files: PushFile[];
}): Promise<PushOutcome> {
  try {
    const response = await fetch("/api/github/push", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });

    const data = (await response.json()) as Omit<PushOutcome, "ok">;
    if (!response.ok) {
      return { ok: false, error: data.error ?? "Push не удался: попробуйте ещё раз." };
    }

    return { ...data, ok: true };
  } catch {
    return { ok: false, error: "Сеть недоступна: проверьте соединение." };
  }
}

export interface PullOutcome {
  ok: boolean;
  files?: PushFile[];
  branch?: string;
  commitSha?: string;
  skipped?: number;
  error?: string;
}

export async function pullProjectFromGithub(input: {
  repo: string;
  branch: string;
}): Promise<PullOutcome> {
  try {
    const response = await fetch("/api/github/pull", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });

    const data = (await response.json()) as Omit<PullOutcome, "ok">;
    if (!response.ok) {
      return { ok: false, error: data.error ?? "Pull не удался: попробуйте ещё раз." };
    }

    return { ...data, ok: true };
  } catch {
    return { ok: false, error: "Сеть недоступна: проверьте соединение." };
  }
}

export interface RepoListItem {
  fullName: string;
  url: string;
  defaultBranch: string;
  private: boolean;
  pushedAt: string | null;
}

export interface RepoListOutcome {
  ok: boolean;
  repos?: RepoListItem[];
  error?: string;
}

export async function fetchGithubRepos(): Promise<RepoListOutcome> {
  try {
    const response = await fetch("/api/github/repos", { cache: "no-store" });
    const data = (await response.json()) as { repos?: RepoListItem[]; error?: string };
    if (!response.ok) return { ok: false, error: data.error ?? "Не удалось получить список репозиториев." };

    return { ok: true, repos: data.repos ?? [] };
  } catch {
    return { ok: false, error: "Сеть недоступна: проверьте соединение." };
  }
}

export interface CreateRepoOutcome {
  ok: boolean;
  fullName?: string;
  url?: string;
  defaultBranch?: string;
  private?: boolean;
  error?: string;
}

export async function createGithubRepo(input: {
  name: string;
  private?: boolean;
  description?: string;
}): Promise<CreateRepoOutcome> {
  try {
    const response = await fetch("/api/github/repos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });

    const data = (await response.json()) as Omit<CreateRepoOutcome, "ok">;
    if (!response.ok) return { ok: false, error: data.error ?? "Репозиторий не создан: попробуйте ещё раз." };

    return { ...data, ok: true };
  } catch {
    return { ok: false, error: "Сеть недоступна: проверьте соединение." };
  }
}

export interface PagesOutcome {
  ok: boolean;
  url?: string;
  created?: boolean;
  buildType?: "workflow" | "branch";
  branch?: string | null;
  error?: string;
}

export async function enableGithubPages(input: {
  repo: string;
  branch?: string;
}): Promise<PagesOutcome> {
  try {
    const response = await fetch("/api/github/pages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });

    const data = (await response.json()) as Omit<PagesOutcome, "ok">;
    if (!response.ok) return { ok: false, error: data.error ?? "GitHub Pages не включён: попробуйте ещё раз." };

    return { ...data, ok: true };
  } catch {
    return { ok: false, error: "Сеть недоступна: проверьте соединение." };
  }
}

export interface GithubSecretOutcome {
  ok: boolean;
  name?: string;
  error?: string;
}

/**
 * Записывает секрет GitHub Actions (`BOT_TOKEN` и т.п.).
 *
 * Значение уходит на наш роут один раз: там оно шифруется ключом репозитория и
 * уходит в GitHub запечатанным. Ответ содержит только имя секрета — значение
 * обратно не возвращается и в localStorage не пишется.
 */
export async function setGithubSecret(input: {
  repo: string;
  name: string;
  value: string;
}): Promise<GithubSecretOutcome> {
  try {
    const response = await fetch("/api/github/secrets", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });

    const data = (await response.json()) as { name?: string; error?: string };
    if (!response.ok || !data.name) {
      return { ok: false, error: data.error ?? "Секрет не записан: попробуйте ещё раз." };
    }

    return { ok: true, name: data.name };
  } catch {
    return { ok: false, error: "Сеть недоступна: проверьте соединение." };
  }
}

export interface GithubRunArtifact {
  id: number;
  name: string;
  sizeBytes: number | null;
  expired: boolean;
  /** Наш роут `/api/github/artifact`: ссылка работает только у вошедшего аккаунта. */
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
  artifacts: GithubRunArtifact[];
}

export interface RunsOutcome {
  ok: boolean;
  repoUrl?: string;
  pagesUrl?: string | null;
  runs?: GithubRun[];
  error?: string;
}

export async function fetchGithubRuns(input: {
  repo: string;
  branch?: string;
}): Promise<RunsOutcome> {
  try {
    const params = new URLSearchParams({ repo: input.repo });
    if (input.branch) params.set("branch", input.branch);

    const response = await fetch(`/api/github/runs?${params.toString()}`, { cache: "no-store" });
    const data = (await response.json()) as Omit<RunsOutcome, "ok">;
    if (!response.ok) return { ok: false, error: data.error ?? "Не удалось проверить сборки." };

    return { ...data, ok: true };
  } catch {
    return { ok: false, error: "Сеть недоступна: проверьте соединение." };
  }
}
