"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Check, Copy, GraduationCap, KeyRound, LogIn, Plus, User, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { fetchClasses, type ClassSummary } from "@/lib/client/classes";
import { cn } from "@/lib/utils";

/**
 * Классы на главной: список групп и два действия — создать и войти по коду.
 *
 * Данные берём с `/api/classes`: страница статическая, сессия — request-time,
 * поэтому «кто я» решает сервер. Гостю панель честно объясняет, что нужен вход.
 * Запрос общий с панелью заданий (`src/lib/client/classes.ts`), поэтому на
 * странице классов список грузится один раз.
 */

type LoadState = "loading" | "ready" | "guest" | "error";

const FIELD =
  "w-full rounded-lg border border-border/60 bg-background px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50";

const ROLE_LABEL: Record<ClassSummary["role"], string> = {
  teacher: "Преподаватель",
  student: "Студент",
};

/** Сколько держать подпись «Скопирован» на кнопке кода приглашения. */
const COPY_FEEDBACK_MS = 1500;

function RoleBadge({ role }: { role: ClassSummary["role"] }) {
  const Icon = role === "teacher" ? GraduationCap : User;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
        role === "teacher"
          ? "border-primary/30 bg-primary/10 text-primary"
          : "border-border/60 bg-muted text-muted-foreground",
      )}
    >
      <Icon className="size-3" aria-hidden="true" />
      {ROLE_LABEL[role]}
    </span>
  );
}

export function ClassesPanel() {
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  function copyInviteCode(value: string) {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(value).then(() => {
      setCopiedCode(value);
      window.setTimeout(() => {
        setCopiedCode((current) => (current === value ? null : current));
      }, COPY_FEEDBACK_MS);
    });
  }

  // setState — только в колбэке промиса: синхронный setState в эффекте даёт
  // каскадный рендер, и правило `react-hooks/set-state-in-effect` это ловит.
  useEffect(() => {
    let cancelled = false;

    void fetchClasses().then((result) => {
      if (cancelled) return;
      setClasses(result.classes);
      setError(result.error);
      setState(result.state);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  async function refresh() {
    const result = await fetchClasses({ force: true });
    setClasses(result.classes);
    setError(result.error);
    setState(result.state);
  }

  function retry() {
    setState("loading");
    void refresh();
  }

  async function send(url: string, payload: Record<string, string>, describe: (item: ClassSummary) => string) {
    setBusy(true);
    setNotice(null);
    setError(null);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as { class?: ClassSummary; error?: string };
      if (!response.ok) {
        setError(data.error ?? "Не получилось: попробуйте ещё раз.");
        return;
      }

      setNotice(data.class ? describe(data.class) : "Готово.");
      await refresh();
    } catch {
      setError("Сеть недоступна: проверьте соединение.");
    } finally {
      setBusy(false);
    }
  }

  function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send("/api/classes", { name }, (item) => {
      setName("");
      return `Класс «${item.name}» создан. Код для студентов: ${item.inviteCode}`;
    });
  }

  function handleJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send("/api/classes/join", { code }, (item) => {
      setCode("");
      return `Вы в классе «${item.name}».`;
    });
  }

  if (state === "guest") {
    return (
      <div className="rounded-xl border border-border/60 p-4 text-sm text-muted-foreground">
        <p className="text-foreground">Классы доступны после входа.</p>
        <p className="mt-1">
          Гость работает один: преподаватель не увидит группу, а прогресс останется в браузере.
        </p>
        <div className="mt-3 flex gap-3">
          <Link href="/register" className="text-foreground underline underline-offset-4">
            Создать аккаунт
          </Link>
          <Link href="/login" className="text-foreground underline underline-offset-4">
            Войти
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {notice ? (
        <p role="status" className="rounded-lg border border-border/60 bg-muted px-3 py-2 text-sm">
          {notice}
        </p>
      ) : null}

      {state === "loading" ? <p className="text-sm text-muted-foreground">Загружаем классы…</p> : null}

      {state === "error" ? (
        <Button variant="outline" size="sm" onClick={retry}>
          Повторить
        </Button>
      ) : null}

      {state === "ready" && classes.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
          Пока ни одного класса. Преподаватель создаёт класс и раздаёт код, студент входит по нему.
        </p>
      ) : null}

      {classes.length > 0 ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {classes.map((item) => (
            <li
              key={item.id}
              className="rounded-2xl border border-border/60 p-4 transition-colors hover:border-border"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/classes/${item.id}`}
                      className="truncate text-base font-semibold underline-offset-4 hover:underline"
                    >
                      {item.name}
                    </Link>
                    <RoleBadge role={item.role} />
                  </div>
                  {item.description ? (
                    <p className="mt-1 text-sm text-muted-foreground">{item.description}</p>
                  ) : null}
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border/60 px-2 py-0.5 text-[11px] text-muted-foreground">
                  <Users className="size-3" aria-hidden="true" />
                  {item.members}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-muted/40 px-3 py-2">
                <KeyRound className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                  Код
                </span>
                <span className="font-mono text-lg font-semibold tracking-[0.2em] text-foreground">
                  {item.inviteCode}
                </span>
                <button
                  type="button"
                  onClick={() => copyInviteCode(item.inviteCode)}
                  className="ml-auto inline-flex items-center gap-1 rounded-lg border border-border/60 bg-background px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                >
                  {copiedCode === item.inviteCode ? (
                    <Check className="size-3 text-success" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3" aria-hidden="true" />
                  )}
                  {copiedCode === item.inviteCode ? "Скопирован" : "Копировать"}
                </button>
              </div>

              <div className="mt-3 flex flex-wrap gap-3 text-xs">
                <Link
                  href={`/classes/${item.id}`}
                  className="text-foreground underline underline-offset-4"
                >
                  Открыть класс →
                </Link>
                {item.role === "teacher" ? (
                  <>
                    <Link
                      href={`/classes/${item.id}/dashboard`}
                      className="text-foreground underline underline-offset-4"
                    >
                      Мои классы
                    </Link>
                    <Link
                      href={`/classes/${item.id}/assignments/new`}
                      className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    >
                      Создать задание
                    </Link>
                    <Link
                      href={`/classes/${item.id}/reports`}
                      className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    >
                      Отчёты
                    </Link>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        <form
          onSubmit={handleCreate}
          className="flex flex-col gap-3 rounded-2xl border border-border/60 p-4"
        >
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
            >
              <Plus className="size-4" />
            </span>
            <div>
              <p className="text-sm font-semibold">Новый класс</p>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                Создайте группу и получите код приглашения.
              </p>
            </div>
          </div>
          <label htmlFor="class-name" className="sr-only">
            Название класса
          </label>
          <input
            id="class-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Например, ИУ-21 · вечерняя группа"
            maxLength={60}
            required
            className={FIELD}
          />
          <Button type="submit" disabled={busy || name.trim().length === 0}>
            <Plus aria-hidden="true" />
            Создать класс
          </Button>
        </form>

        <form
          onSubmit={handleJoin}
          className="flex flex-col gap-3 rounded-2xl border border-border/60 p-4"
        >
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-muted text-foreground"
            >
              <LogIn className="size-4" />
            </span>
            <div>
              <p className="text-sm font-semibold">Войти по коду</p>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                Введите 8-символьный код преподавателя.
              </p>
            </div>
          </div>
          <label htmlFor="class-code" className="sr-only">
            Код приглашения
          </label>
          <input
            id="class-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="ABCD2345"
            autoComplete="off"
            spellCheck={false}
            className={`${FIELD} text-center font-mono text-lg uppercase tracking-[0.25em]`}
          />
          <Button
            type="submit"
            variant="outline"
            disabled={busy || code.trim().length === 0}
          >
            <LogIn aria-hidden="true" />
            Войти в класс
          </Button>
        </form>
      </div>
    </div>
  );
}

