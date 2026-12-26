"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ClassTabs } from "@/components/classes/ClassTabs";
import { SubmissionReportView } from "@/components/classes/SubmissionReport";
import { Button } from "@/components/ui/button";
import type { AssignmentFile } from "@/lib/classes/assignment-logic";
import { downloadText, toCsv } from "@/lib/classes/report-export";
import type { SubmissionReport } from "@/lib/classes/test-results";
import { STACK_LABEL } from "@/lib/client/assignments";
import { cn } from "@/lib/utils";

interface ReportStudent {
  id: string;
  name: string | null;
  email: string;
}

interface ReportSubmission {
  assignmentId: string;
  studentId: string;
  submissionId: string;
  status: string;
  passed: boolean;
  submittedAt: string;
  testsPassed: number;
  testsTotal: number;
  attempts: number;
}

interface ReportAssignment {
  id: string;
  title: string;
  stack: 'javascript' | 'typescript' | 'react';
  files: number;
  tests: number;
  allowMultipleSubmissions: boolean;
  submissions: ReportSubmission[];
}

interface ReportsResponse {
  reports?: {
    classId: string;
    className: string;
    students: ReportStudent[];
    assignments: ReportAssignment[];
  };
  error?: string;
}

interface FullReport {
  id: string;
  studentId: string;
  studentName: string | null;
  studentEmail: string;
  status: string;
  passed: boolean;
  files: AssignmentFile[];
  testsPassed: number;
  testsTotal: number;
  submittedAt: string;
  report: SubmissionReport;
}

function formatDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("ru-RU");
}

/**
 * Отчёты преподавателя: задание раскрывается в таблицу всех студентов класса.
 * Галочка — принятая работа, крестик — тесты не прошли, прочерк — сдачи нет.
 */
export function ClassReports({ classId }: { classId: string }) {
  const [state, setState] = useState<"loading" | "ready" | "guest" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ReportsResponse["reports"] | null>(null);
  const [openReport, setOpenReport] = useState<Record<string, FullReport | null>>({});
  const [busyReport, setBusyReport] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch(`/api/classes/${classId}/reports`, { cache: "no-store" });
        if (cancelled) return;
        if (response.status === 401) {
          setState("guest");
          return;
        }

        const payload = (await response.json()) as ReportsResponse;
        if (!response.ok || !payload.reports) {
          setError(payload.error ?? "Не удалось загрузить отчёты.");
          setState("error");
          return;
        }

        setData(payload.reports);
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

  function exportCsv() {
    if (!data) return;

    const rows: string[][] = [
      ["Студент", "Почта", "Задание", "Стек", "Статус", "Тесты", "Попыток", "Когда", "ID сдачи"],
    ];

    for (const assignment of data.assignments) {
      for (const student of data.students) {
        const submission = assignment.submissions.find((item) => item.studentId === student.id);
        rows.push([
          student.name ?? student.email,
          student.email,
          assignment.title,
          STACK_LABEL[assignment.stack],
          submission ? (submission.passed ? "сдано" : "не прошло") : "не сдано",
          submission ? `${submission.testsPassed}/${submission.testsTotal}` : "—",
          submission ? String(submission.attempts) : "0",
          submission ? formatDate(submission.submittedAt) : "—",
          submission?.submissionId ?? "",
        ]);
      }
    }

    downloadText(`class-${classId}-reports.csv`, toCsv(rows), "text/csv;charset=utf-8");
  }

  async function loadReport(assignmentId: string, submission: ReportSubmission) {
    const key = submission.submissionId;
    if (openReport[key]) {
      setOpenReport((previous) => ({ ...previous, [key]: null }));
      return;
    }

    setBusyReport(key);
    setError(null);

    try {
      const response = await fetch(
        `/api/assignments/${assignmentId}/submission/${submission.submissionId}`,
        { cache: "no-store" },
      );
      const payload = (await response.json()) as { submission?: FullReport; error?: string };

      if (!response.ok || !payload.submission) {
        setError(payload.error ?? "Не удалось загрузить отчёт.");
        return;
      }

      setOpenReport((previous) => ({ ...previous, [key]: payload.submission ?? null }));
    } catch {
      setError("Сеть недоступна: проверьте соединение.");
    } finally {
      setBusyReport(null);
    }
  }


  if (state === "loading") return <p className="text-sm text-muted-foreground">Собираем отчёты…</p>;

  if (state === "guest") {
    return (
      <div className="rounded-xl border border-border/60 p-4 text-sm text-muted-foreground">
        Отчёты доступны после входа.
      </div>
    );
  }

  if (state === "error" || !data) {
    return (
      <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
        <p>{error ?? "Отчёты недоступны."}</p>
        <Link href={`/classes/${classId}`} className="mt-3 inline-block underline underline-offset-4">
          ← К классу
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <header>
        <Link href={`/classes/${classId}`} className="text-xs text-muted-foreground underline-offset-4 hover:underline">
          ← {data.className}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Отчёты</h1>
          <Button size="sm" variant="outline" onClick={exportCsv} className="mt-3">
            Экспорт CSV
          </Button>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Все студенты класса и статус каждой сдачи. Нажмите на задание, чтобы раскрыть таблицу.
        </p>
      </header>

      <ClassTabs classId={classId} isTeacher />

      {error ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {data.assignments.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
          В классе ещё нет заданий.
        </p>
      ) : null}

      <div className="flex flex-col gap-3">
        {data.assignments.map((assignment) => {
          const accepted = assignment.submissions.filter((item) => item.passed).length;
          return (
            <details key={assignment.id} className="rounded-2xl border border-border/60 p-3">
              <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2 px-1 py-1">
                <span className="font-medium">{assignment.title}</span>
                <span className="text-[11px] text-muted-foreground">
                  {STACK_LABEL[assignment.stack]} · принято {accepted} из {data.students.length} ·{" "}
                  {assignment.allowMultipleSubmissions ? "пересдача разрешена" : "одна сдача"}
                </span>
              </summary>


              <div className="mt-3 overflow-x-auto rounded-xl border border-border/60">
                <table className="w-full min-w-[34rem] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border/60 text-[11px] uppercase tracking-wide text-muted-foreground">
                      <th className="p-2.5 font-medium">Студент</th>
                      <th className="p-2.5 font-medium">Статус</th>
                      <th className="p-2.5 font-medium">Тесты</th>
                      <th className="p-2.5 font-medium">Попыток</th>
                      <th className="p-2.5 font-medium">Когда</th>
                      <th className="p-2.5 font-medium">Отчёт</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.students.map((student) => {
                      const submission = assignment.submissions.find(
                        (item) => item.studentId === student.id,
                      );
                      const full = submission ? openReport[submission.submissionId] : null;

                      return (
                        <tr key={student.id} className="border-b border-border/40 last:border-b-0">
                          <td className="p-2.5">
                            <span className="block font-medium">{student.name ?? student.email}</span>
                            {student.name ? (
                              <span className="block text-[11px] text-muted-foreground">{student.email}</span>
                            ) : null}
                          </td>
                          <td className="p-2.5">
                            {submission ? (
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 text-xs",
                                  submission.passed ? "text-foreground" : "text-destructive",
                                )}
                              >
                                <span aria-hidden="true">{submission.passed ? "✓" : "✕"}</span>
                                {submission.passed ? "Сдано" : "Не прошло"}
                              </span>
                            ) : (
                              <span className="text-xs text-muted-foreground">— не сдано</span>
                            )}
                          </td>
                          <td className="p-2.5 text-xs text-muted-foreground">
                            {submission ? `${submission.testsPassed}/${submission.testsTotal}` : "—"}
                          </td>
                          <td className="p-2.5 text-xs text-muted-foreground">
                            {submission ? submission.attempts : "—"}
                          </td>
                          <td className="p-2.5 text-xs text-muted-foreground">
                            {submission ? formatDate(submission.submittedAt) : "—"}
                          </td>
                          <td className="p-2.5">
                            {submission ? (
                              <Button
                                size="xs"
                                variant="outline"
                                disabled={busyReport === submission.submissionId}
                                onClick={() => void loadReport(assignment.id, submission)}
                              >
                                {busyReport === submission.submissionId
                                  ? "…"
                                  : full
                                    ? "Скрыть"
                                    : "Открыть"}
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {assignment.submissions.map((submission) => {
                const full = openReport[submission.submissionId];
                if (!full) return null;
                return (
                  <div key={submission.submissionId} className="mt-2">
                    <SubmissionReportView submission={full} />
                  </div>
                );
              })}
            </details>
          );
        })}
      </div>
    </div>
  );
}
