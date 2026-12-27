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
  error: string | null;
}

export async function fetchGithubConnection(): Promise<GithubConnection> {
  try {
    const response = await fetch("/api/github/connection", { cache: "no-store" });
    if (response.status === 401) return { state: "guest", login: null, error: null };

    const data = (await response.json()) as { connected?: boolean; login?: string | null; error?: string };
    if (!response.ok) {
      return { state: "error", login: null, error: data.error ?? "Не удалось проверить подключение GitHub." };
    }

    return {
      state: data.connected ? "connected" : "disconnected",
      login: data.login ?? null,
      error: null,
    };
  } catch {
    return { state: "error", login: null, error: "Сеть недоступна: проверьте соединение." };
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
