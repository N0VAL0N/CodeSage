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
          {shown.map((item) => (
            <li key={item.id} className="rounded-xl border border-border/60 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">{item.title}</p>
                <p className="text-[11px] text-muted-foreground">
                  {STACK_LABEL[item.stack]} · файлов: {item.files} · тестов: {item.tests}
                </p>
              </div>

              {item.description ? (
                <p className="mt-1 text-sm leading-5 text-muted-foreground">{item.description}</p>
              ) : null}

              <p className="mt-2 text-[11px] text-muted-foreground">
                {item.role === "student"
                  ? item.locked
                    ? `Принято ${formatDate(item.submittedAt)} · повторная сдача запрещена`
                    : item.submitted
                      ? `Сдано ${formatDate(item.submittedAt)}`
                      : item.lastStatus === "failed"
                        ? "Тесты не прошли — можно попробовать снова"
                        : "Ещё не сдано"
                  : `Принято ${item.submittedCount ?? 0} из ${item.students ?? 0}`}
              </p>

              <div className="mt-2 flex flex-wrap items-center gap-3">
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
          ))}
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
