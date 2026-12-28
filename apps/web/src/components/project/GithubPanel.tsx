"use client";

import { useCallback, useEffect, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  connectGithubToken,
  consumeGithubOAuthError,
  createGithubRepo,
  disconnectGithubToken,
  enableGithubPages,
  fetchGithubConnection,
  fetchGithubRepos,
  fetchGithubRuns,
  GITHUB_OAUTH_START_URL,
  pullProjectFromGithub,
  pushProjectToGithub,
  setGithubSecret,
  type GithubConnection,
  type GithubRun,
  type RepoListItem,
} from "@/lib/client/github";
import {
  clearProjectGithubLink,
  deleteGithubLinkRemote,
  fetchGithubLinks,
  onProjectGithubLink,
  readProjectGithubLink,
  saveGithubLinkRemote,
  takePendingProjectGithubLink,
  writeProjectGithubLink,
  type ProjectGithubLink,
} from "@/lib/client/github-links";
import { filesLabel } from "@/lib/client/plural";
import { isPushablePath, parseRepoRef, repoHtmlUrl } from "@/lib/github/repo";

const FIELD =
  "w-full rounded-lg border border-border/60 bg-background px-2.5 py-1.5 text-xs outline-none focus-visible:border-ring";

/**
 * Куда ведёт ссылка «создать токен»: PAT с правами `repo` и `workflow`.
 * Без `workflow` GitHub не принимает `.github/workflows/*.yml` — а именно с них
 * и собираются APK и страница мини-приложения.
 */
const TOKEN_PAGE = "https://github.com/settings/tokens/new?scopes=repo,workflow&description=CodeSage";

interface GithubPanelProps {
  /** Файлы песочницы (пути): из них собирается снимок для push. */
  files: string[];
  readFile: (path: string) => Promise<string>;
  writeFile: (path: string, content: string) => Promise<void>;
  deleteFile: (path: string) => Promise<{ exitCode: number; output: string }>;
  autoCheckpoint: (message: string) => Promise<{ exitCode: number; output: string }>;
  refreshGit: () => Promise<void>;
  /** Идентификатор открытого проекта: к нему привязывается репозиторий. */
  sessionId?: string;
}

/**
 * GitHub рядом с историей песочницы: подключение (OAuth кнопкой или PAT),
 * создание репозитория, push/pull, GitHub Pages и проверка сборок.
 *
 * Токен уходит на сервер один раз и живёт в KV: браузер его не хранит и не
 * пересылает в GitHub. Push — снимок файлов одним коммитом в выбранной ветке,
 * pull — замена файлов песочницы файлами ветки (перед этим авточекпоинт, так
 * что откат остаётся в истории). Pages и сборки — те же серверные роуты, что
 * зовёт агент инструментами `github_*`.
 */
export function GithubPanel({
  files,
  readFile,
  writeFile,
  deleteFile,
  autoCheckpoint,
  refreshGit,
  sessionId,
}: GithubPanelProps) {
  const [connection, setConnection] = useState<GithubConnection | null>(null);
  const [token, setToken] = useState("");
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("main");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<
    "connect" | "disconnect" | "push" | "pull" | "create" | "pages" | "runs" | "secret" | "unlink" | null
  >(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [repos, setRepos] = useState<RepoListItem[]>([]);
  const [newRepo, setNewRepo] = useState("");
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const [pagesUrl, setPagesUrl] = useState<string | null>(null);
  const [runs, setRuns] = useState<GithubRun[] | null>(null);
  const [secretName, setSecretName] = useState("BOT_TOKEN");
  const [secretValue, setSecretValue] = useState("");
  /** Привязка открытого проекта к репозиторию: подставляется в форму сама. */
  const [link, setLink] = useState<ProjectGithubLink | null>(null);

  useEffect(() => {
    let cancelled = false;

    void fetchGithubConnection().then((result) => {
      if (cancelled) return;

      // Ошибку неудачного входа через GitHub callback кладёт в cookie: показываем
      // её один раз и сразу удаляем, иначе неудача прошла бы молча.
      const oauthError = consumeGithubOAuthError();
      if (oauthError) setError(oauthError);

      // Привязка из localStorage поднимается сразу после первого ответа: панель
      // открывается с уже заполненным репозиторием этого проекта.
      if (sessionId) {
        // Агент мог привязать репозиторий, пока вкладка «Изменения» не была
        // открыта: забираем необработанную привязку, иначе она бы потерялась.
        const local = takePendingProjectGithubLink(sessionId) ?? readProjectGithubLink(sessionId);
        if (local) {
          setLink(local);
          setRepo(local.repo);
          setBranch(local.branch);
        }
      }

      setConnection(result);
      if (result.state !== "connected") return;

      void fetchGithubRepos().then((list) => {
        if (!cancelled && list.ok && list.repos) setRepos(list.repos);
      });

      if (!sessionId) return;
      // Серверная копия привязки важнее локальной: она переживает чистку браузера.
      void fetchGithubLinks().then((links) => {
        if (cancelled) return;
        const remote = links[sessionId];
        if (!remote) return;

        setLink(remote);
        setRepo(remote.repo);
        setBranch(remote.branch);
        writeProjectGithubLink(sessionId, remote);
      });
    });

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  // Живая привязка от агента: `github_create_repo` / `github_push` уже записали
  // репозиторий в localStorage и на сервер, панели остаётся показать его сразу.
  useEffect(() => {
    if (!sessionId) return;

    return onProjectGithubLink((event) => {
      if (event.sessionId !== sessionId) return;

      const next: ProjectGithubLink = { repo: event.repo, branch: event.branch };
      setLink(next);
      setRepo(next.repo);
      setBranch(next.branch);
      setNote(`Агент привязал проект к репозиторию ${next.repo}@${next.branch}.`);
    });
  }, [sessionId]);

  /** Запоминает, что проект привязан к репозиторию: localStorage + БД. */
  const persistLink = useCallback(
    (nextRepo: string, nextBranch: string) => {
      const cleanRepo = nextRepo.trim();
      const cleanBranch = nextBranch.trim() || "main";
      const next: ProjectGithubLink = { repo: cleanRepo, branch: cleanBranch };
      setLink(next);

      if (!sessionId || cleanRepo.length === 0) return;
      writeProjectGithubLink(sessionId, next);
      void saveGithubLinkRemote(sessionId, next);
    },
    [sessionId],
  );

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

      setConnection({ state: "connected", login: result.login, oauth: connection?.oauth ?? false, auth: "pat", error: null });
      setToken("");
      setNote(`GitHub подключён: @${result.login}. Токен хранится на сервере.`);
    } finally {
      setBusy(null);
    }
  }, [connection?.oauth, token]);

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

      setConnection({
        state: "disconnected",
        login: null,
        oauth: connection?.oauth ?? false,
        auth: null,
        error: null,
      });
      setRepos([]);
      setRuns(null);
      setPagesUrl(null);

      // Сервер уже удалил привязки вместе с токеном: локальную копию чистим тоже,
      // чтобы панель не подставляла репозиторий отключённого аккаунта.
      if (sessionId) clearProjectGithubLink(sessionId);
      setLink(null);
      setRepo("");
      setBranch("main");

      setNote("GitHub отключён: токен и привязки проектов удалены с сервера.");
    } finally {
      setBusy(null);
    }
  }, [connection?.oauth, sessionId]);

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
      // Успешный push — момент, когда проект точно связан с репозиторием.
      persistLink(repo, result.branch ?? branch);
      setNote(
        `Отправлено ${filesLabel(result.files ?? 0)} в ${repo}@${result.branch ?? branch}` +
          `${short ? ` · коммит ${short}` : ""}${result.created ? " · ветка создана" : ""}.`,
      );
      setMessage("");
    } finally {
      setBusy(null);
    }
  }, [branch, files, message, persistLink, readFile, repo]);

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
      persistLink(repo, result.branch ?? branch);
      setNote(
        `Получено ${filesLabel(remote.size)} из ветки ${result.branch ?? branch}` +
          `${short ? ` (${short})` : ""}${result.skipped ? ` · пропущено бинарных: ${result.skipped}` : ""}.`,
      );
    } finally {
      setBusy(null);
    }
  }, [autoCheckpoint, branch, deleteFile, files, persistLink, refreshGit, repo, writeFile]);

  const handleCreateRepo = useCallback(async () => {
    if (newRepo.trim().length === 0) return;

    setBusy("create");
    setError(null);
    setNote(null);

    try {
      const created = await createGithubRepo({ name: newRepo, private: newRepoPrivate });
      if (!created.ok || !created.fullName) {
        setError(created.error ?? "Репозиторий не создан.");
        return;
      }

      setRepo(created.fullName);
      setBranch(created.defaultBranch ?? "main");
      persistLink(created.fullName, created.defaultBranch ?? "main");
      setNewRepo("");
      setRepos((previous) => [
        {
          fullName: created.fullName ?? "",
          url: created.url ?? "",
          defaultBranch: created.defaultBranch ?? "main",
          private: created.private ?? newRepoPrivate,
          pushedAt: null,
        },
        ...previous,
      ]);
      setNote(
        `Репозиторий ${created.fullName} создан (${created.private ? "приватный" : "публичный"}). ` +
          "Теперь можно сделать Push.",
      );
    } finally {
      setBusy(null);
    }
  }, [newRepo, newRepoPrivate, persistLink]);

  const handleEnablePages = useCallback(async () => {
    if (repo.trim().length === 0) return;

    setBusy("pages");
    setError(null);
    setNote(null);

    try {
      const result = await enableGithubPages({ repo });
      if (!result.ok || !result.url) {
        setError(result.error ?? "GitHub Pages не включён.");
        return;
      }

      setPagesUrl(result.url);
      persistLink(repo, branch);
      setNote(
        `GitHub Pages ${result.created ? "включён" : "уже был включён"}${result.buildType === "workflow" ? " (режим GitHub Actions)" : ""}: ${result.url}`,
      );
    } finally {
      setBusy(null);
    }
  }, [branch, persistLink, repo]);

  const handleCheckRuns = useCallback(async () => {
    if (repo.trim().length === 0) return;

    setBusy("runs");
    setError(null);
    setNote(null);

    try {
      const result = await fetchGithubRuns({ repo, branch: branch.trim() || undefined });
      if (!result.ok || !result.runs) {
        setError(result.error ?? "Не удалось проверить сборки.");
        return;
      }

      setRuns(result.runs);
      setPagesUrl(result.pagesUrl ?? null);
      if (result.runs.length === 0) {
        setNote("Запусков ещё нет: workflow появится после push с файлами .github/workflows/*.yml.");
      }
    } finally {
      setBusy(null);
    }
  }, [branch, repo]);

  const handleSaveSecret = useCallback(async () => {
    if (repo.trim().length === 0 || secretName.trim().length === 0 || secretValue.length === 0) return;

    setBusy("secret");
    setError(null);
    setNote(null);

    try {
      const result = await setGithubSecret({ repo, name: secretName, value: secretValue });
      if (!result.ok) {
        setError(result.error ?? "Секрет не записан.");
        return;
      }

      // Значение стираем сразу после записи: в браузере оно не хранится.
      setSecretValue("");
      setNote(`Секрет ${result.name ?? secretName.trim().toUpperCase()} записан в ${repo}. Значение на сервере не сохраняется.`);
    } finally {
      setBusy(null);
    }
  }, [repo, secretName, secretValue]);

  const handleUnlink = useCallback(async () => {
    if (!sessionId) return;

    setBusy("unlink");
    setError(null);
    setNote(null);

    try {
      clearProjectGithubLink(sessionId);
      const removed = await deleteGithubLinkRemote(sessionId);
      setLink(null);
      setNote(
        removed
          ? "Проект отвязан от репозитория: файлы в GitHub остались, подстановка убрана."
          : "Проект отвязан локально; на сервере привязка не удалилась (нужен вход в аккаунт).",
      );
    } finally {
      setBusy(null);
    }
  }, [sessionId]);

  const connected = connection?.state === "connected";
  /** Ссылка на привязанный репозиторий: кликабельная, если адрес разобран. */
  const linkedRef = link ? parseRepoRef(link.repo) : null;
  const linkedUrl = linkedRef ? repoHtmlUrl(linkedRef) : null;

  /** Форма PAT: основной способ, если OAuth не настроен, и запасной — если настроен. */
  const patForm = (
    <>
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
        Нужен personal access token с правами <span className="font-mono">repo</span> (репозитории,
        секреты Actions, Pages) и{" "}
        <span className="font-mono">workflow</span>.{" "}
        <a
          href={TOKEN_PAGE}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-4 hover:text-foreground"
        >
          Создать токен на GitHub →
        </a>
      </p>
    </>
  );

  return (
    <section className="rounded-2xl border border-border/60 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">GitHub</h2>
          <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
            репозиторий, push/pull, Pages и сборки через сервер: токен в браузер не попадает
          </p>
        </div>
        {connected ? (
          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
            @{connection.login ?? "github"}
            {connection.auth === "oauth" ? " · OAuth" : ""}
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
          {link && sessionId ? (
            <p className="flex flex-wrap items-center gap-1 text-[11px] leading-4 text-muted-foreground">
              <span>
                Проект привязан:{" "}
                {linkedUrl ? (
                  <a
                    href={linkedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono underline underline-offset-4 hover:text-foreground"
                  >
                    {link.repo}
                  </a>
                ) : (
                  <span className="font-mono">{link.repo}</span>
                )}
                @{link.branch}
              </span>
              <button
                type="button"
                onClick={() => void handleUnlink()}
                disabled={busy !== null}
                className="underline underline-offset-4 hover:text-foreground disabled:opacity-40"
              >
                {busy === "unlink" ? "отвязываю…" : "отвязать"}
              </button>
            </p>
          ) : null}
          {repos.length > 0 ? (
            <select
              value={repos.some((item) => item.fullName === repo) ? repo : ""}
              onChange={(event) => {
                const picked = repos.find((item) => item.fullName === event.target.value);
                if (!picked) return;
                setRepo(picked.fullName);
                setBranch(picked.defaultBranch);
              }}
              aria-label="Мой репозиторий"
              className={FIELD}
            >
              <option value="">Выбрать из моих репозиториев…</option>
              {repos.map((item) => (
                <option key={item.fullName} value={item.fullName}>
                  {item.fullName}
                  {item.private ? " · приватный" : ""}
                </option>
              ))}
            </select>
          ) : null}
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
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleEnablePages()}
              disabled={busy !== null || repo.trim().length === 0}
            >
              {busy === "pages" ? "Включаю…" : "Включить Pages"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleCheckRuns()}
              disabled={busy !== null || repo.trim().length === 0}
            >
              {busy === "runs" ? "Проверяю…" : "Проверить сборку"}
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
          <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
            <input
              value={newRepo}
              onChange={(event) => setNewRepo(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void handleCreateRepo();
              }}
              placeholder="новый репозиторий: имя"
              aria-label="Имя нового репозитория"
              className={`${FIELD} min-w-0 flex-1`}
            />
            <label className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={newRepoPrivate}
                onChange={(event) => setNewRepoPrivate(event.target.checked)}
              />
              приватный
            </label>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleCreateRepo()}
              disabled={busy !== null || newRepo.trim().length === 0}
            >
              {busy === "create" ? "Создаю…" : "Создать"}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
            <input
              value={secretName}
              onChange={(event) => setSecretName(event.target.value)}
              placeholder="BOT_TOKEN"
              aria-label="Имя секрета GitHub Actions"
              autoComplete="off"
              className={`${FIELD} w-32 shrink-0 font-mono`}
            />
            <input
              type="password"
              value={secretValue}
              onChange={(event) => setSecretValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void handleSaveSecret();
              }}
              placeholder="значение секрета"
              aria-label="Значение секрета GitHub Actions"
              autoComplete="off"
              className={`${FIELD} min-w-0 flex-1`}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleSaveSecret()}
              disabled={
                busy !== null ||
                repo.trim().length === 0 ||
                secretName.trim().length === 0 ||
                secretValue.length === 0
              }
            >
              {busy === "secret" ? "Записываю…" : "Записать секрет"}
            </Button>
            <p className="w-full text-[11px] leading-4 text-muted-foreground">
              Секрет Actions (например, <span className="font-mono">BOT_TOKEN</span>): шифруется ключом
              репозитория на сервере, в браузере и в чате значение не сохраняется.
            </p>
          </div>
          {pagesUrl ? (
            <a
              href={pagesUrl}
              target="_blank"
              rel="noreferrer"
              className="truncate font-mono text-[11px] text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              GitHub Pages: {pagesUrl}
            </a>
          ) : null}
          {runs ? (
            <div className="flex flex-col gap-1 rounded-lg border border-border/60 p-2 text-[11px] leading-4">
              <span className="text-muted-foreground">Последние сборки:</span>
              {runs.length === 0 ? (
                <span className="text-muted-foreground">запусков ещё нет</span>
              ) : (
                runs.slice(0, 3).map((run) => (
                  <div key={run.id} className="flex flex-col gap-0.5">
                    <a
                      href={run.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-4 hover:text-foreground"
                    >
                      {run.name} · {run.conclusion ?? run.status}
                    </a>
                    {run.artifacts.map((artifact) =>
                      artifact.expired ? (
                        <span key={artifact.id} className="text-muted-foreground">
                          {artifact.name} · артефакт истёк
                        </span>
                      ) : (
                        <a
                          key={artifact.id}
                          href={artifact.downloadUrl}
                          className="underline underline-offset-4 hover:text-foreground"
                        >
                          Скачать {artifact.name}
                        </a>
                      ),
                    )}
                  </div>
                ))
              )}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          {connection.oauth ? (
            <div className="flex flex-col gap-1">
              <a
                href={GITHUB_OAUTH_START_URL}
                className={buttonVariants({ variant: "outline", size: "sm", className: "w-full" })}
              >
                Войти через GitHub
              </a>
              <p className="text-[11px] leading-4 text-muted-foreground">
                Откроется страница GitHub: права <span className="font-mono">repo</span> и{" "}
                <span className="font-mono">workflow</span> — репозитории, секреты Actions, файлы workflow,
                Pages и сборки.
              </p>
            </div>
          ) : null}

          {connection.oauth ? (
            <details className="text-[11px] text-muted-foreground">
              <summary className="cursor-pointer select-none">или вставить токен вручную</summary>
              <div className="mt-2 flex flex-col gap-2">{patForm}</div>
            </details>
          ) : (
            <div className="flex flex-col gap-2">{patForm}</div>
          )}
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

