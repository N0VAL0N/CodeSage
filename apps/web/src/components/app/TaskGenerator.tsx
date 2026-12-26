"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  DEFAULT_TASK_DIFFICULTY,
  DEFAULT_TASK_LANGUAGE,
  TASK_DIFFICULTIES,
  TASK_LANGUAGES,
  type GeneratedLesson,
  type TaskDifficulty,
  type TaskLanguage,
} from "@/lib/classes/task-generation";
import { budgetPlanFromDb, canGenerateTasks } from "@/lib/billing/plan";
import { fetchMe } from "@/lib/client/auth";
import { saveGeneratedTask } from "@/lib/client/generated-tasks";
import { cn } from "@/lib/utils";

interface QuotaResponse {
  plan: string;
  limit: number | null;
  used: number;
  remaining: number | null;
  resetAt: number;
  unlimited: boolean;
  error?: string;
}

interface GenerateResponse {
  task?: GeneratedLesson;
  quota?: QuotaResponse;
  error?: string;
}

const FIELD =
  "w-full rounded-lg border border-border/60 bg-background px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * Генератор личной задачи: сложность, стек и тема.
 *
 * Генерация — платный LLM-роут, поэтому кнопка открывает форму, а не дергает
 * API при каждом клике. После успеха задача сохраняется в localStorage и
 * открывается в общей песочнице (`TaskWorkspace`): тесты прогоняет браузерный
 * esbuild-wasm, сервер видит только запрос на генерацию.
 */
export function TaskGenerator() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [difficulty, setDifficulty] = useState<TaskDifficulty>(DEFAULT_TASK_DIFFICULTY);
  const [language, setLanguage] = useState<TaskLanguage>(DEFAULT_TASK_LANGUAGE);
  const [topic, setTopic] = useState("");
  const [quota, setQuota] = useState<QuotaResponse | null>(null);
  const [guest, setGuest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [access, setAccess] = useState<"loading" | "allowed" | "denied" | "guest">("loading");

  useEffect(() => {
    let cancelled = false;

    void fetchMe().then((data) => {
      if (cancelled) return;
      if (!data.user) {
        setAccess("guest");
        return;
      }
      setAccess(canGenerateTasks(budgetPlanFromDb(data.user.plan)) ? "allowed" : "denied");
    });

    return () => {
      cancelled = true;
    };
  }, []);

  async function loadQuota() {
    try {
      const response = await fetch("/api/tasks/quota", { cache: "no-store" });
      if (response.status === 401) {
        setGuest(true);
        setQuota(null);
        return;
      }

      if (!response.ok) return;
      setGuest(false);
      setQuota((await response.json()) as QuotaResponse);
    } catch {
      // Форма всё равно откроется: окончательный ответ даст сам генератор.
    }
  }

  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  function openDialog() {
    setOpen(true);
    setError(null);
    void loadQuota();
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || guest) return;

    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/lessons/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          difficulty,
          language,
          ...(topic.trim() ? { prompt: topic.trim() } : {}),
        }),
      });
      const data = (await response.json()) as GenerateResponse;

      if (response.status === 401) {
        setGuest(true);
        setError("Нужен вход в аккаунт: лимит генераций считается по пользователю.");
        return;
      }

      if (!response.ok || !data.task) {
        setError(data.error ?? "Не удалось сгенерировать задачу.");
        if (data.quota) setQuota(data.quota);
        return;
      }

      if (data.quota) setQuota(data.quota);
      const id = saveGeneratedTask(data.task);
      setOpen(false);
      router.push(`/tasks/generated/${id}/solve`);
    } catch {
      setError("Сеть недоступна: проверьте соединение.");
    } finally {
      setBusy(false);
    }
  }

  const exhausted = !guest && quota !== null && !quota.unlimited && (quota.remaining ?? 0) <= 0;

  if (access === "loading") return null;

  if (access !== "allowed") {
    return (
      <div className="max-w-xs rounded-xl border border-border/60 p-3 text-xs leading-5 text-muted-foreground">
        <p className="font-medium text-foreground">Генерация задач — тарифы Pro и Team</p>
        <p className="mt-1">
          {access === "guest"
            ? "Войдите и подключите Pro или Team, чтобы создавать личные задачи."
            : "На Free и Standard доступен каталог задач. Генерация открывается на Pro и Team."}
        </p>
        <Link href={access === "guest" ? "/login" : "/pricing"} className="mt-2 inline-block text-foreground underline underline-offset-4">
          {access === "guest" ? "Войти" : "Посмотреть тарифы"} →
        </Link>
      </div>
    );
  }

  return (
    <>
      <Button size="lg" className="h-10 px-5" onClick={openDialog}>
        Сгенерировать задачу
      </Button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-background/70 p-4 backdrop-blur-sm sm:p-8"
          role="dialog"
          aria-modal="true"
          aria-label="Сгенерировать задачу"
          onClick={() => setOpen(false)}
        >
          <div
            className="my-auto w-full max-w-2xl rounded-2xl border border-border/60 bg-background p-5 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold tracking-tight">Сгенерировать задачу</h2>
                <p className="mt-1 max-w-lg text-xs leading-5 text-muted-foreground">
                  Задача откроется в песочнице с наставником: файлы, проверки и подсказки — как в
                  каталоге. На тарифах Pro и Team генерация не ограничена счётчиком.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg border border-border/60 px-2 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
              >
                Закрыть
              </button>
            </div>

            {guest ? (
              <div className="mt-4 rounded-xl border border-border/60 bg-muted/40 p-3 text-sm">
                <p className="font-medium">Генератор доступен после входа</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Личная генерация входит в тарифы Pro и Team и привязывается к аккаунту.
                </p>
                <div className="mt-3 flex gap-3 text-xs">
                  <Link href="/login" className="text-foreground underline underline-offset-4">
                    Войти
                  </Link>
                  <Link href="/register" className="text-foreground underline underline-offset-4">
                    Создать аккаунт
                  </Link>
                </div>
              </div>
            ) : null}

            <form onSubmit={generate} className="mt-5 flex flex-col gap-5">
              <div>
                <label htmlFor="task-topic" className="text-sm font-medium">
                  Тема или что потренировать
                </label>
                <input
                  id="task-topic"
                  value={topic}
                  onChange={(event) => setTopic(event.target.value)}
                  placeholder="Например: группировка массива объектов без лишних проходов"
                  maxLength={600}
                  className={`${FIELD} mt-2`}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Можно оставить пустым — тогда тема будет по основам выбранного стека.
                </p>
              </div>


              <fieldset>
                <legend className="text-sm font-medium">Сложность</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  {TASK_DIFFICULTIES.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setDifficulty(item.id)}
                      aria-pressed={difficulty === item.id}
                      className={cn(
                        "rounded-xl border p-3 text-left transition-colors",
                        difficulty === item.id
                          ? "border-foreground/40 bg-muted"
                          : "border-border/60 hover:bg-muted/50",
                      )}
                    >
                      <span className="text-sm font-medium">{item.label}</span>
                      <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">
                        {item.files} файл(а) · {item.tests} проверки · ~{item.minutes} мин
                      </span>
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-sm font-medium">Язык или фреймворк</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  {TASK_LANGUAGES.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setLanguage(item.id)}
                      aria-pressed={language === item.id}
                      className={cn(
                        "rounded-xl border p-3 text-left transition-colors",
                        language === item.id
                          ? "border-foreground/40 bg-muted"
                          : "border-border/60 hover:bg-muted/50",
                      )}
                    >
                      <span className="text-sm font-medium">{item.label}</span>
                      <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">
                        {item.description}
                      </span>
                    </button>
                  ))}
                </div>
              </fieldset>

              {quota ? (
                <p className="rounded-xl border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                  {quota.unlimited
                    ? "Pro/Team: генерация задач без ограничений."
                    : `Осталось сегодня: ${quota.remaining} из ${quota.limit}.`}
                </p>
              ) : null}

              {exhausted ? (
                <p className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  Дневной лимит генераций исчерпан. Он обнулится в UTC-полночь.
                </p>
              ) : null}

              {error ? (
                <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {error}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
                >
                  Отмена
                </button>
                <Button type="submit" size="lg" className="h-10 px-5" disabled={busy || guest || exhausted}>
                  {busy ? "Генерирую…" : "Создать и открыть"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}

