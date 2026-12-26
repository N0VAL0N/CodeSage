"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { useProjectAnalyze } from "@/hooks/use-project-analyze";
import {
  STACK_LABEL,
  fetchAssignments,
  type AssignmentDetail,
  type AssignmentItem,
} from "@/lib/client/assignments";
import { setProjectSource } from "@/lib/client/project-source";
import { saveProjectRecord, touchProject } from "@/lib/client/projects";
import { saveProjectSession } from "@/lib/client/session-storage";
import { cn } from "@/lib/utils";

type StatusTone = "success" | "destructive" | "muted";

const TONE_CLASS: Record<StatusTone, string> = {
  success: "border-success/40 text-success",
  destructive: "border-destructive/40 text-destructive",
  muted: "border-border/60 text-muted-foreground",
};

/** Статус сдачи одной строкой: студент видит свою работу, преподаватель — счёт. */
function statusMeta(item: AssignmentItem): { label: string; tone: StatusTone } {
  if (item.role === "teacher") {
    const submitted = item.submittedCount ?? 0;
    const total = item.students ?? 0;
    return {
      label: `Принято ${submitted} из ${total}`,
      tone: total > 0 && submitted >= total ? "success" : "muted",
    };
  }

  if (item.locked) {
    return {
      label: `Принято ${formatDate(item.submittedAt)} · пересдача запрещена`,
      tone: "success",
    };
  }
  if (item.submitted) {
    return { label: `Сдано ${formatDate(item.submittedAt)}`, tone: "success" };
  }
  if (item.lastStatus === "failed") {
    return { label: "Тесты не прошли — можно снова", tone: "destructive" };
  }
  return { label: "Ещё не сдано", tone: "muted" };
}

function formatDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("ru-RU");
}

interface AssignmentListProps {
  classId?: string;
  limit?: number;
  /** Кнопка «Посмотреть все» на странице класса. */
  allHref?: string;
  emptyText?: string;
}

/**
 * Список заданий класса или всех классов пользователя.
 *
 * Студент запускает задание в песочнице; преподаватель видит прогресс и уходит
 * в отчёты. Скрытые тесты в ответе API для студента отсутствуют, поэтому этот
 * компонент не может их показать даже случайно.
 */
export function AssignmentList({ classId, limit, allHref, emptyText }: AssignmentListProps) {
  const router = useRouter();
  const { analyze, isRunning, error: analyzeError } = useProjectAnalyze();
  const [items, setItems] = useState<AssignmentItem[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "guest" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await fetchAssignments(classId);
    setItems(result.items);
    setError(result.error);
    setState(result.state);
  }, [classId]);

  useEffect(() => {
    let cancelled = false;

    void fetchAssignments(classId).then((result) => {
      if (cancelled) return;
      setItems(result.items);
      setError(result.error);
      setState(result.state);
    });

    return () => {
      cancelled = true;
    };
  }, [classId]);

  async function start(item: AssignmentItem) {
    setStartingId(item.id);
    setError(null);

    try {
      const response = await fetch(`/api/assignments/${item.id}`, { cache: "no-store" });
      const data = (await response.json()) as { assignment?: AssignmentDetail; error?: string };
      if (!response.ok || !data.assignment) {
        setError(data.error ?? "Не удалось открыть задание.");
        return;
      }

      const files = data.assignment.starterFiles;
      if (files.length === 0) {
        setError("В задании нет стартовых файлов: попросите преподавателя их добавить.");
        return;
      }

      const session = await analyze(files, item.title, `Задание класса «${item.className}»`);
      if (!session) return;

      session.assignment = {
        id: item.id,
        title: item.title,
        className: item.className,
        description: item.description,
        allowCreateFiles: item.allowCreateFiles,
        allowMultipleSubmissions: item.allowMultipleSubmissions,
        locked: data.assignment.locked === true,
        allowedPaths: files.map((file) => file.path),
      };

      setProjectSource(session.sessionId, files);
      saveProjectSession(session);
      saveProjectRecord(session);
      touchProject(session.sessionId);
      router.push("/project");
    } catch {
      setError("Не удалось открыть задание: попробуйте ещё раз.");
    } finally {
      setStartingId(null);
    }
  }

  const shown = limit ? items.slice(0, limit) : items;
  const refresh = useCallback(() => {
    setState("loading");
    void load();
  }, [load]);

  if (state === "guest") {
    return (
      <div className="rounded-xl border border-border/60 p-4 text-sm text-muted-foreground">
        Задания доступны после входа в аккаунт.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {analyzeError ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {analyzeError}
        </p>
      ) : null}

      {state === "loading" ? <p className="text-sm text-muted-foreground">Загружаем задания…</p> : null}

      {state === "error" ? (
        <Button variant="outline" size="sm" onClick={refresh}>
          Повторить
        </Button>
      ) : null}

      {state === "ready" && items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
          {emptyText ?? "Заданий пока нет."}
        </p>
      ) : null}

      {shown.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {shown.map((item) => {
            const status = statusMeta(item);

            return (
              <li
                key={item.id}
                className="rounded-2xl border border-border/60 p-4 transition-colors hover:border-foreground/20"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">{item.title}</p>
                    <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                      {STACK_LABEL[item.stack]} · файлов: {item.files} · тестов: {item.tests}
                      {item.dueDate ? ` · до ${formatDate(item.dueDate)}` : ""}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-full border px-2 py-0.5 text-[11px]",
                      TONE_CLASS[status.tone],
                    )}
                  >
                    {status.label}
                  </span>
                </div>

                {item.description ? (
                  <p className="mt-2 text-sm leading-5 text-muted-foreground">{item.description}</p>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center gap-3">
                  {item.role === "student" ? (
                    <Button
                      size="sm"
                      onClick={() => void start(item)}
                      disabled={startingId === item.id || isRunning || item.files === 0}
                    >
                      {startingId === item.id || isRunning
                        ? "Открываю…"
                        : item.locked
                          ? "Открыть работу"
                          : item.submitted
                            ? "Открыть снова"
                            : "Начать"}
                    </Button>
                  ) : (
                    <Link
                      href={`/classes/${item.classId}/reports`}
                      className="text-xs text-foreground underline underline-offset-4"
                    >
                      Отчёты по классу →
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {allHref && limit && items.length > limit ? (
        <Link href={allHref} className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground">
          Посмотреть все задания ({items.length}) →
        </Link>
      ) : null}
    </div>
  );
}
