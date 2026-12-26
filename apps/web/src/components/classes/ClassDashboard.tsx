"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { STACK_LABEL } from "@/lib/client/assignments";
import type {
  ClassDashboard as ClassDashboardData,
  DashboardRecentSubmission,
} from "@/lib/classes/dashboard";
import { cn } from "@/lib/utils";

type DashboardTab = "overview" | "assignments" | "reports" | "students" | "settings";

const TABS: ReadonlyArray<{ id: DashboardTab; label: string }> = [
  { id: "overview", label: "Обзор" },
  { id: "assignments", label: "Задания" },
  { id: "reports", label: "Отчёты" },
  { id: "students", label: "Студенты" },
  { id: "settings", label: "Настройки" },
];

const ROLE_LABEL: Record<ClassDashboardData["class"]["role"], string> = {
  teacher: "Преподаватель",
  student: "Студент",
};

function stackLabel(value: string): string {
  return STACK_LABEL[value as keyof typeof STACK_LABEL] ?? value;
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("ru-RU");
}

function formatPercent(value: number | null): string {
  return value === null ? "—" : `${value}%`;
}

function MetricCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl border border-border/60 bg-card p-4">
      <p className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight">{value}</p>
      {hint ? <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-border/70 p-5 text-sm leading-6 text-muted-foreground">
      {children}
    </div>
  );
}

function SubmissionStatus({ item }: { item: DashboardRecentSubmission }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs",
        item.passed ? "text-success" : "text-destructive",
      )}
    >
      <span aria-hidden="true">{item.passed ? "✓" : "✕"}</span>
      {item.passed ? "принято" : "не прошло"}
    </span>
  );
}

/**
 * Дашборд преподавателя: сайдбар-вкладки, шапка класса и метрики из БД.
 * Компонент только рисует то, что вернул `/api/classes/[id]/dashboard`:
 * никаких захардкоженных чисел, пустые состояния — честные.
 */
export function ClassDashboard({ classId }: { classId: string }) {
  const [state, setState] = useState<"loading" | "ready" | "guest" | "forbidden" | "error">(
    "loading",
  );
  const [data, setData] = useState<ClassDashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<DashboardTab>("overview");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch(`/api/classes/${classId}/dashboard`, {
          cache: "no-store",
        });
        if (cancelled) return;
        if (response.status === 401) {
          setState("guest");
          return;
        }
        if (response.status === 403) {
          setState("forbidden");
          return;
        }

        const payload = (await response.json()) as {
          dashboard?: ClassDashboardData;
          error?: string;
        };
        if (!response.ok || !payload.dashboard) {
          setError(payload.error ?? "Не удалось загрузить дашборд класса.");
          setState("error");
          return;
        }

        setData(payload.dashboard);
        setState("ready");
      } catch {
        if (cancelled) return;
        setError("Сеть недоступна: проверьте соединение.");
        setState("error");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [classId]);

  async function copyInviteCode() {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.class.inviteCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Не удалось скопировать код приглашения.");
    }
  }

  if (state === "loading") {
    return <p className="text-sm text-muted-foreground">Собираем дашборд класса…</p>;
  }

  if (state === "guest") {
    return (
      <div className="rounded-2xl border border-border/60 p-5 text-sm text-muted-foreground">
        <p className="text-foreground">Дашборд доступен после входа.</p>
        <div className="mt-3 flex gap-3">
          <Link href="/login" className="text-foreground underline underline-offset-4">
            Войти
          </Link>
          <Link href="/register" className="text-foreground underline underline-offset-4">
            Создать аккаунт
          </Link>
        </div>
      </div>
    );
  }

  if (state === "forbidden") {
    return (
      <div className="rounded-2xl border border-border/60 p-5 text-sm text-muted-foreground">
        <p className="text-foreground">Дашборд доступен только преподавателю класса.</p>
        <Link
          href={`/classes/${classId}`}
          className="mt-3 inline-block underline underline-offset-4"
        >
          ← К классу
        </Link>
      </div>
    );
  }

  if (state === "error" || !data) {
    return (
      <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-5 text-sm text-destructive">
        <p>{error ?? "Дашборд недоступен."}</p>
        <Link href="/classes" className="mt-3 inline-block underline underline-offset-4">
          ← Все классы
        </Link>
      </div>
    );
  }

  const { metrics, class: classInfo } = data;


  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <header>
        <Link
          href="/classes"
          className="text-xs text-muted-foreground underline-offset-4 hover:underline"
        >
          ← Все классы
        </Link>

        <div className="mt-3 overflow-hidden rounded-3xl border border-border/60 bg-card shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4 bg-linear-to-br from-muted/70 via-card to-card p-5">
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
                {ROLE_LABEL[classInfo.role]} · участников {classInfo.members}
              </p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight">{classInfo.name}</h1>
              {classInfo.description ? (
                <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
                  {classInfo.description}
                </p>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">Описание класса не заполнено.</p>
              )}
            </div>

            <div className="flex flex-col items-start gap-2 rounded-2xl border border-border/60 bg-background/70 p-3 sm:items-end">
              <p className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
                Код приглашения
              </p>
              <div className="flex items-center gap-2">
                <span className="font-mono text-lg font-semibold tracking-[0.12em]">
                  {classInfo.inviteCode}
                </span>
                <Button size="xs" variant="outline" onClick={() => void copyInviteCode()}>
                  {copied ? "Скопировано" : "Копировать"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </header>

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      <div className="flex flex-col gap-5 lg:flex-row">
        <aside className="shrink-0 lg:w-56">
          <nav
            aria-label="Разделы дашборда"
            className="flex gap-1 overflow-x-auto rounded-2xl border border-border/60 bg-card p-1.5 lg:flex-col"
          >
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={tab === item.id ? "page" : undefined}
                onClick={() => setTab(item.id)}
                className={cn(
                  "shrink-0 rounded-xl px-3 py-2 text-left text-sm transition-colors",
                  tab === item.id
                    ? "bg-foreground font-medium text-background"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="mt-3 hidden flex-col gap-2 rounded-2xl border border-border/60 bg-card p-3 text-xs lg:flex">
            <Link
              href={`/classes/${classId}/assignments`}
              className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Все задания →
            </Link>
            <Link
              href={`/classes/${classId}/reports`}
              className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Полные отчёты →
            </Link>
            <Link
              href={`/classes/${classId}`}
              className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Страница класса →
            </Link>
          </div>
        </aside>


        <main className="min-w-0 flex-1">
          {tab === "overview" ? (
            <div className="flex flex-col gap-4">
              {metrics.students === 0 ? (
                <EmptyState>
                  В классе пока нет студентов. Поделитесь кодом приглашения{" "}
                  <span className="font-mono text-foreground">{classInfo.inviteCode}</span> — после
                  входа студенты появятся здесь.
                </EmptyState>
              ) : null}

              {metrics.assignments === 0 ? (
                <EmptyState>
                  <p>Заданий пока нет — метрики появятся после первого задания и сдач.</p>
                  <Link
                    href={`/classes/${classId}/assignments/new`}
                    className={cn(buttonVariants({ size: "sm" }), "mt-3")}
                  >
                    Создать задание
                  </Link>
                </EmptyState>
              ) : null}

              {metrics.students > 0 || metrics.assignments > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <MetricCard label="Студенты" value={metrics.students} hint="участники с ролью студента" />
                  <MetricCard label="Задания" value={metrics.assignments} hint="все задания класса" />
                  <MetricCard
                    label="Сдано работ"
                    value={`${metrics.submissions} / ${metrics.totalCells}`}
                    hint={
                      metrics.submissionRate === null
                        ? "сдач пока нет"
                        : `${metrics.submissionRate}% покрытия заданий`
                    }
                  />
                  <MetricCard
                    label="Принято"
                    value={metrics.accepted}
                    hint={
                      metrics.acceptanceRate === null
                        ? "проверенных сдач нет"
                        : `${metrics.acceptanceRate}% от сданных работ`
                    }
                  />
                  <MetricCard label="Не прошло" value={metrics.failed} hint="тесты не пройдены" />
                  <MetricCard label="Ожидает" value={metrics.awaiting} hint="пары «студент × задание» без сдачи" />
                  <MetricCard
                    label="Тесты"
                    value={`${metrics.testsPassed} / ${metrics.testsTotal}`}
                    hint={metrics.testsRate === null ? "тестов пока нет" : `${metrics.testsRate}% пройдено`}
                  />
                  <MetricCard
                    label="Средние попытки"
                    value={metrics.averageAttempts ?? "—"}
                    hint={metrics.averageAttempts === null ? "сдач пока нет" : "на одну работу"}
                  />
                </div>
              ) : null}


              <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
                <section className="rounded-2xl border border-border/60 bg-card p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-sm font-medium">Последние сдачи</h2>
                    <Link
                      href={`/classes/${classId}/reports`}
                      className="text-[11px] text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    >
                      Все отчёты →
                    </Link>
                  </div>

                  {data.recent.length === 0 ? (
                    <p className="mt-3 text-xs leading-5 text-muted-foreground">
                      Сдач пока нет: как только студент отправит работу, она появится здесь.
                    </p>
                  ) : (
                    <ul className="mt-2 divide-y divide-border/40">
                      {data.recent.map((item) => (
                        <li
                          key={`${item.assignmentId}:${item.studentId}`}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">
                              {item.studentName ?? item.studentEmail}
                            </p>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {item.assignmentTitle} · тесты {item.testsPassed}/{item.testsTotal}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <SubmissionStatus item={item} />
                            <span className="font-mono text-[10px] text-muted-foreground">
                              {formatDate(item.submittedAt)}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="rounded-2xl border border-border/60 bg-card p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-sm font-medium">Прогресс по заданиям</h2>
                    <Link
                      href={`/classes/${classId}/assignments`}
                      className="text-[11px] text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    >
                      К заданиям →
                    </Link>
                  </div>

                  {data.assignments.length === 0 ? (
                    <p className="mt-3 text-xs leading-5 text-muted-foreground">
                      Заданий пока нет — прогресс появится после их создания.
                    </p>
                  ) : (
                    <ul className="mt-3 flex flex-col gap-3">
                      {data.assignments.map((assignment) => (
                        <li key={assignment.id}>
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="truncate text-xs font-medium">{assignment.title}</p>
                            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                              {assignment.accepted}/{assignment.students}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-foreground transition-[width] duration-300"
                              style={{
                                width: `${assignment.students > 0 ? Math.round((assignment.accepted / assignment.students) * 100) : 0}%`,
                              }}
                            />
                          </div>
                          <p className="mt-1 text-[10px] text-muted-foreground">
                            сдано {assignment.submitted} · принято {assignment.accepted} · ожидает{" "}
                            {assignment.awaiting}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          ) : null}


          {tab === "assignments" ? (
            <section className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">Задания класса</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Данные о сдачах обновляются вместе с дашбордом.
                  </p>
                </div>
                <Link
                  href={`/classes/${classId}/assignments/new`}
                  className={cn(buttonVariants({ size: "sm" }))}
                >
                  Создать задание
                </Link>
              </div>

              {data.assignments.length === 0 ? (
                <EmptyState>
                  В классе ещё нет заданий. Создайте первое — или попросите агента в конструкторе.
                </EmptyState>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-border/60 bg-card">
                  <table className="w-full min-w-[45rem] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-border/60 text-[11px] uppercase tracking-wide text-muted-foreground">
                        <th className="p-3 font-medium">Задание</th>
                        <th className="p-3 font-medium">Стек</th>
                        <th className="p-3 font-medium">Сдано</th>
                        <th className="p-3 font-medium">Принято</th>
                        <th className="p-3 font-medium">Ожидает</th>
                        <th className="p-3 font-medium">Успешность</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.assignments.map((assignment) => (
                        <tr key={assignment.id} className="border-b border-border/40 last:border-b-0">
                          <td className="p-3">
                            <p className="font-medium">{assignment.title}</p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              файлов {assignment.files} · тестов {assignment.tests}
                              {assignment.allowMultipleSubmissions ? " · пересдача разрешена" : " · одна сдача"}
                            </p>
                          </td>
                          <td className="p-3 text-xs text-muted-foreground">
                            {stackLabel(assignment.stack)}
                          </td>
                          <td className="p-3 text-xs">
                            {assignment.submitted} из {assignment.students}
                          </td>
                          <td className="p-3 text-xs text-success">{assignment.accepted}</td>
                          <td className="p-3 text-xs text-muted-foreground">{assignment.awaiting}</td>
                          <td className="p-3 text-xs">{formatPercent(assignment.passRate)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}

          {tab === "reports" ? (
            <section className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">Отчёты</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Сводка по заданиям. Полные таблицы студентов и сдачи открываются в отдельном
                    разделе класса.
                  </p>
                </div>
                <Link
                  href={`/classes/${classId}/reports`}
                  className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
                >
                  Открыть полные отчёты
                </Link>
              </div>

              {data.assignments.length === 0 ? (
                <EmptyState>Отчёты появятся после создания заданий и первых сдач.</EmptyState>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-border/60 bg-card">
                  <table className="w-full min-w-[38rem] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-border/60 text-[11px] uppercase tracking-wide text-muted-foreground">
                        <th className="p-3 font-medium">Задание</th>
                        <th className="p-3 font-medium">Сдано</th>
                        <th className="p-3 font-medium">Принято</th>
                        <th className="p-3 font-medium">Не прошло</th>
                        <th className="p-3 font-medium">Ожидает</th>
                        <th className="p-3 font-medium">Успешность</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.assignments.map((assignment) => (
                        <tr key={assignment.id} className="border-b border-border/40 last:border-b-0">
                          <td className="p-3 font-medium">{assignment.title}</td>
                          <td className="p-3 text-xs">{assignment.submitted}</td>
                          <td className="p-3 text-xs text-success">{assignment.accepted}</td>
                          <td className="p-3 text-xs text-destructive">{assignment.failed}</td>
                          <td className="p-3 text-xs text-muted-foreground">{assignment.awaiting}</td>
                          <td className="p-3 text-xs">{formatPercent(assignment.passRate)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}


          {tab === "students" ? (
            <section className="flex flex-col gap-4">
              <div>
                <h2 className="text-lg font-semibold tracking-tight">Студенты</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Все участники с ролью студента и их прогресс по заданиям класса.
                </p>
              </div>

              {data.students.length === 0 ? (
                <EmptyState>
                  В классе пока нет студентов. Код приглашения:{" "}
                  <span className="font-mono text-foreground">{classInfo.inviteCode}</span>.
                </EmptyState>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-border/60 bg-card">
                  <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-border/60 text-[11px] uppercase tracking-wide text-muted-foreground">
                        <th className="p-3 font-medium">Студент</th>
                        <th className="p-3 font-medium">Сдано</th>
                        <th className="p-3 font-medium">Принято</th>
                        <th className="p-3 font-medium">Не прошло</th>
                        <th className="p-3 font-medium">Ожидает</th>
                        <th className="p-3 font-medium">Последняя сдача</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.students.map((student) => (
                        <tr key={student.id} className="border-b border-border/40 last:border-b-0">
                          <td className="p-3">
                            <span className="block font-medium">
                              {student.name ?? student.email}
                            </span>
                            {student.name ? (
                              <span className="block text-[11px] text-muted-foreground">
                                {student.email}
                              </span>
                            ) : null}
                          </td>
                          <td className="p-3 text-xs">{student.submitted}</td>
                          <td className="p-3 text-xs text-success">{student.accepted}</td>
                          <td className="p-3 text-xs text-destructive">{student.failed}</td>
                          <td className="p-3 text-xs text-muted-foreground">{student.awaiting}</td>
                          <td className="p-3 font-mono text-[10px] text-muted-foreground">
                            {formatDate(student.lastSubmittedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}


          {tab === "settings" ? (
            <section className="flex flex-col gap-4">
              <div>
                <h2 className="text-lg font-semibold tracking-tight">Настройки класса</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Параметры приглашения и быстрые переходы. Название и описание класса берутся из
                  БД без подмены значений.
                </p>
              </div>

              <dl className="grid gap-3 rounded-2xl border border-border/60 bg-card p-4 sm:grid-cols-2">
                <div>
                  <dt className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
                    Название
                  </dt>
                  <dd className="mt-1 text-sm font-medium">{classInfo.name}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
                    Роль пользователя
                  </dt>
                  <dd className="mt-1 text-sm font-medium">{ROLE_LABEL[classInfo.role]}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
                    Описание
                  </dt>
                  <dd className="mt-1 text-sm leading-6 text-muted-foreground">
                    {classInfo.description ?? "Описание не заполнено."}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
                    Код приглашения
                  </dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold tracking-[0.12em]">
                      {classInfo.inviteCode}
                    </span>
                    <Button size="xs" variant="outline" onClick={() => void copyInviteCode()}>
                      {copied ? "Скопировано" : "Копировать"}
                    </Button>
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
                    Участники
                  </dt>
                  <dd className="mt-1 text-sm">
                    {classInfo.members} · студентов {data.students.length}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
                    Вы в классе с
                  </dt>
                  <dd className="mt-1 font-mono text-xs text-muted-foreground">
                    {formatDate(classInfo.joinedAt)}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap gap-2">
                <Link
                  href={`/classes/${classId}/assignments/new`}
                  className={cn(buttonVariants({ size: "sm" }))}
                >
                  Конструктор задания
                </Link>
                <Link
                  href={`/classes/${classId}/reports`}
                  className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
                >
                  Полные отчёты
                </Link>
                <Link
                  href={`/classes/${classId}`}
                  className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
                >
                  Страница класса
                </Link>
              </div>
            </section>
          ) : null}
        </main>
      </div>
    </div>
  );
}

