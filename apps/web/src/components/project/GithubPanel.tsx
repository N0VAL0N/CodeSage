"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  connectGithubToken,
  disconnectGithubToken,
  fetchGithubConnection,
  pullProjectFromGithub,
  pushProjectToGithub,
  type GithubConnection,
} from "@/lib/client/github";
import { filesLabel } from "@/lib/client/plural";
import { isPushablePath } from "@/lib/github/repo";

const FIELD =
  "w-full rounded-lg border border-border/60 bg-background px-2.5 py-1.5 text-xs outline-none focus-visible:border-ring";

/** Куда ведёт ссылка «создать токен»: PAT с правом `repo`. */
const TOKEN_PAGE = "https://github.com/settings/tokens/new?scopes=repo&description=CodeSage";

interface GithubPanelProps {
  /** Файлы песочницы (пути): из них собирается снимок для push. */
  files: string[];
  readFile: (path: string) => Promise<string>;
  writeFile: (path: string, content: string) => Promise<void>;
  deleteFile: (path: string) => Promise<{ exitCode: number; output: string }>;
  autoCheckpoint: (message: string) => Promise<{ exitCode: number; output: string }>;
  refreshGit: () => Promise<void>;
}

/**
 * GitHub рядом с историей песочницы: подключение PAT, push и pull.
 *
 * Токен уходит на сервер один раз и живёт в KV: браузер его не хранит и не
 * пересылает в GitHub. Push — снимок файлов одним коммитом в выбранной ветке,
 * pull — замена файлов песочницы файлами ветки (перед этим авточекпоинт, так
 * что откат остаётся в истории).
 */
export function GithubPanel({
  files,
  readFile,
  writeFile,
  deleteFile,
  autoCheckpoint,
  refreshGit,
}: GithubPanelProps) {
  const [connection, setConnection] = useState<GithubConnection | null>(null);
  const [token, setToken] = useState("");
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("main");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<"connect" | "disconnect" | "push" | "pull" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchGithubConnection().then((result) => {
      if (!cancelled) setConnection(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleConnect = useCallback(async () => {
    if (token.trim().length === 0) return;

    setBusy("connect");
    setError(null);
    setNote(null);

    try {
      const result = await connectGithubToken(token);
      if (!result.ok || !result.login) {
        setError(result.error ?? "GitHub не принял токен.");
        return;
      }

      setConnection({ state: "connected", login: result.login, error: null });
      setToken("");
      setNote(`GitHub подключён: @${result.login}. Токен хранится на сервере.`);
    } finally {
      setBusy(null);
    }
  }, [token]);

  const handleDisconnect = useCallback(async () => {
    setBusy("disconnect");
    setError(null);
    setNote(null);

    try {
      const done = await disconnectGithubToken();
      if (!done) {
        setError("Не удалось отключить GitHub: попробуйте ещё раз.");
        return;
      }

      setConnection({ state: "disconnected", login: null, error: null });
      setNote("GitHub отключён: токен удалён с сервера.");
    } finally {
      setBusy(null);
    }
  }, []);

  const handlePush = useCallback(async () => {
    setBusy("push");
    setError(null);
    setNote(null);

    try {
      const payload = await Promise.all(
        files.filter(isPushablePath).map(async (path) => ({ path, content: await readFile(path) })),
      );

      const result = await pushProjectToGithub({ repo, branch, message, files: payload });
      if (!result.ok) {
        setError(result.error ?? "Push не удался.");
        return;
      }

      const short = result.commitSha ? result.commitSha.slice(0, 7) : "";
      setNote(
        `Отправлено ${filesLabel(result.files ?? 0)} в ${repo}@${result.branch ?? branch}` +
          `${short ? ` · коммит ${short}` : ""}${result.created ? " · ветка создана" : ""}.`,
      );
      setMessage("");
    } finally {
      setBusy(null);
    }
  }, [branch, files, message, readFile, repo]);

  const handlePull = useCallback(async () => {
    const confirmed = window.confirm(
      `Заменить файлы песочницы файлами из ${repo || "репозитория"}?\n\n` +
        "Текущее состояние сначала сохранится чекпоинтом — откат останется в истории.",
    );
    if (!confirmed) return;

    setBusy("pull");
    setError(null);
    setNote(null);

    try {
      const checkpoint = await autoCheckpoint("Перед pull из GitHub");
      if (checkpoint.exitCode !== 0) {
        setError("Не удалось сделать чекпоинт перед pull: попробуйте ещё раз.");
        return;
      }

      const result = await pullProjectFromGithub({ repo, branch });
      if (!result.ok || !result.files) {
        setError(result.error ?? "Pull не удался.");
        return;
      }

      const remote = new Map(result.files.map((file) => [file.path, file.content]));

      for (const [path, content] of remote) {
        await writeFile(path, content);
      }
      for (const path of files) {
        if (!remote.has(path) && isPushablePath(path)) await deleteFile(path);
      }

      await refreshGit();

      const short = result.commitSha ? result.commitSha.slice(0, 7) : "";
      setNote(
        `Получено ${filesLabel(remote.size)} из ветки ${result.branch ?? branch}` +
          `${short ? ` (${short})` : ""}${result.skipped ? ` · пропущено бинарных: ${result.skipped}` : ""}.`,
      );
    } finally {
      setBusy(null);
    }
  }, [autoCheckpoint, branch, deleteFile, files, refreshGit, repo, writeFile]);

  const connected = connection?.state === "connected";

  return (
    <section className="rounded-2xl border border-border/60 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">GitHub</h2>
          <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
            push и pull через сервер: токен хранится на сервере и в браузер не попадает
          </p>
        </div>
        {connected ? (
          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
            @{connection.login ?? "github"}
          </span>
        ) : null}
      </div>

      {connection === null ? (
        <p className="mt-3 text-[11px] leading-4 text-muted-foreground">Проверяем подключение…</p>
      ) : connection.state === "guest" ? (
        <p className="mt-3 text-[11px] leading-4 text-muted-foreground">
          Войдите в аккаунт, чтобы подключить GitHub: токен привязывается к пользователю.
        </p>
      ) : connection.state === "error" ? (
        <p className="mt-3 text-[11px] leading-4 text-destructive">{connection.error}</p>
      ) : connected ? (
        <div className="mt-3 flex flex-col gap-2">
          <input
            value={repo}
            onChange={(event) => setRepo(event.target.value)}
            placeholder="owner/repo или ссылка на репозиторий"
            aria-label="Репозиторий GitHub"
            className={FIELD}
          />
          <div className="flex gap-2">
            <input
              value={branch}
              onChange={(event) => setBranch(event.target.value)}
              placeholder="main"
              aria-label="Ветка"
              className={`${FIELD} w-28 shrink-0`}
            />
            <input
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Сообщение коммита"
              aria-label="Сообщение коммита в GitHub"
              className={FIELD}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handlePush()}
              disabled={busy !== null || files.length === 0 || repo.trim().length === 0}
            >
              {busy === "push" ? "Отправляю…" : `Push · ${filesLabel(files.length)}`}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handlePull()}
              disabled={busy !== null || repo.trim().length === 0}
            >
              {busy === "pull" ? "Забираю…" : "Pull"}
            </Button>
            <button
              type="button"
              onClick={() => void handleDisconnect()}
              disabled={busy !== null}
              className="ml-auto text-[11px] text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-40"
            >
              {busy === "disconnect" ? "отключаю…" : "отключить"}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          <input
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void handleConnect();
            }}
            placeholder="ghp_… или github_pat_…"
            aria-label="Токен GitHub"
            autoComplete="off"
            className={FIELD}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleConnect()}
            disabled={busy !== null || token.trim().length === 0}
          >
            {busy === "connect" ? "Проверяю…" : "Подключить"}
          </Button>
          <p className="text-[11px] leading-4 text-muted-foreground">
            Нужен personal access token с правом <span className="font-mono">repo</span>.{" "}
            <a
              href={TOKEN_PAGE}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-4 hover:text-foreground"
            >
              Создать токен на GitHub →
            </a>
          </p>
        </div>
      )}

      {error ? (
        <p role="alert" className="mt-2 text-[11px] leading-4 text-destructive">
          {error}
        </p>
      ) : null}

      {note ? <p className="mt-2 font-mono text-[11px] leading-4 text-muted-foreground">{note}</p> : null}
    </section>
  );
}

