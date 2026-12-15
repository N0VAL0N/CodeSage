"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { fetchClasses, type ClassSummary } from "@/lib/client/classes";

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

export function ClassesPanel() {
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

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
        <ul className="flex flex-col gap-2">
          {classes.map((item) => (
            <li key={item.id} className="rounded-xl border border-border/60 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link
                  href={`/classes/${item.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {item.name}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {ROLE_LABEL[item.role]} · участников: {item.members}
                </p>
              </div>
              {item.description ? (
                <p className="mt-1 text-sm text-muted-foreground">{item.description}</p>
              ) : null}
              <p className="mt-2 text-xs text-muted-foreground">
                Код: <span className="font-mono text-foreground">{item.inviteCode}</span>
              </p>
              <div className="mt-2 flex flex-wrap gap-3 text-xs">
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

      <div className="grid gap-4 md:grid-cols-2">
        <form onSubmit={handleCreate} className="flex flex-col gap-2 rounded-xl border border-border/60 p-4">
          <label htmlFor="class-name" className="text-sm font-medium">
            Создать класс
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
          <Button type="submit" size="sm" disabled={busy || name.trim().length === 0}>
            Создать
          </Button>
        </form>

        <form onSubmit={handleJoin} className="flex flex-col gap-2 rounded-xl border border-border/60 p-4">
          <label htmlFor="class-code" className="text-sm font-medium">
            Войти по коду
          </label>
          <input
            id="class-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="ABCD2345"
            autoComplete="off"
            spellCheck={false}
            className={`${FIELD} font-mono uppercase`}
          />
          <Button type="submit" variant="outline" size="sm" disabled={busy || code.trim().length === 0}>
            Войти
          </Button>
        </form>
      </div>
    </div>
  );
}

