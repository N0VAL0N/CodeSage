"use client";

import type { AssignmentFile } from "@/lib/classes/assignment-logic";
import type { SubmissionReport } from "@/lib/classes/test-results";
import { cn } from "@/lib/utils";

/**
 * Полный отчёт по сдаче для преподавателя.
 *
 * Секции идут в порядке, в котором их удобно проверять: сначала итог тестов,
 * затем план и диалог с агентом, и только потом код решения. Длинные тексты
 * свёрнуты в `<details>`, чтобы список работ оставался читаемым.
 */

export interface SubmissionReportViewProps {
  submission: {
    studentName: string | null;
    studentEmail: string;
    status: string;
    files: AssignmentFile[];
    report: SubmissionReport;
    submittedAt: string;
    testsPassed: number;
    testsTotal: number;
  };
}

const STATUS_LABEL: Record<string, string> = {
  passed: "Тесты пройдены",
  failed: "Тесты не пройдены",
  submitted: "Сдано без тестов",
};

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("ru-RU");
}

function Section({
  title,
  meta,
  children,
}: {
  title: string;
  meta?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border/60 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-xs font-medium">{title}</h4>
        {meta ? <p className="text-[11px] text-muted-foreground">{meta}</p> : null}
      </div>
      <div className="mt-2 text-xs leading-5">{children}</div>
    </section>
  );
}

export function SubmissionReportView({ submission }: SubmissionReportViewProps) {
  const { report } = submission;
  const plan = report.plan ? Object.values(report.plan.nodes) : [];
  const requests = report.requests ?? [];
  const events = report.events ?? [];
  const tests = report.tests ?? [];

  return (
    <div className="mt-2 space-y-2 rounded-xl border border-border/60 bg-muted/20 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-sm font-medium">
            {submission.studentName ?? submission.studentEmail}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {submission.studentEmail} · {formatDate(submission.submittedAt)}
          </p>
        </div>
        <p
          className={cn(
            "rounded-full border px-2 py-0.5 text-[11px]",
            submission.status === "failed"
              ? "border-destructive/40 text-destructive"
              : "border-border/60 text-muted-foreground",
          )}
        >
          {STATUS_LABEL[submission.status] ?? submission.status} · тесты{" "}
          {submission.testsPassed}/{submission.testsTotal}
        </p>
      </div>

      {report.note ? (
        <p className="rounded-lg border border-border/60 bg-background px-2 py-1.5 text-[11px] leading-5 text-muted-foreground">
          {report.note}
        </p>
      ) : null}

      <div className="grid gap-2 lg:grid-cols-2">
        <Section title="Результаты скрытых тестов" meta={`${tests.length}`}>
          {tests.length === 0 ? (
            <p className="text-muted-foreground">У задания нет скрытых тестов.</p>
          ) : (
            <ul className="space-y-1">
              {tests.map((test) => (
                <li key={test.name} className="flex flex-col gap-0.5">
                  <span
                    className={cn(
                      "font-medium",
                      test.status === "passed" ? "text-foreground" : "text-destructive",
                    )}
                  >
                    {test.status === "passed" ? "✓" : "✕"} {test.name}
                    {typeof test.durationMs === "number" ? (
                      <span className="ml-1 font-normal text-muted-foreground">
                        {test.durationMs} мс
                      </span>
                    ) : null}
                  </span>
                  {test.message ? (
                    <span className="text-muted-foreground">{test.message}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="План агента" meta={plan.length > 0 ? `${plan.length} шаг(ов)` : undefined}>
          {plan.length === 0 ? (
            <p className="text-muted-foreground">План не строился: студент не запускал агента.</p>
          ) : (
            <ol className="space-y-2">
              {plan.map((node) => (
                <li key={node.id}>
                  <p className="font-medium">
                    {node.title}{" "}
                    <span className="font-normal text-muted-foreground">· {node.status}</span>
                  </p>
                  {node.instruction ? (
                    <p className="text-muted-foreground">{node.instruction}</p>
                  ) : null}
                  {node.files.length > 0 ? (
                    <p className="font-mono text-[10px] text-muted-foreground">
                      {node.files.join(", ")}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </Section>
      </div>


      <Section title="Запросы и ответы агента" meta={`${requests.length}`}>
        {requests.length === 0 ? (
          <p className="text-muted-foreground">Студент не обращался к агенту.</p>
        ) : (
          <ol className="max-h-72 space-y-2 overflow-auto pr-1">
            {requests.map((entry, index) => (
              <li
                key={`${entry.role}-${index}`}
                className={cn(
                  "rounded-lg border px-2 py-1.5",
                  entry.role === "user"
                    ? "border-border/60 bg-background"
                    : "border-border/40 bg-muted/40",
                )}
              >
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  {entry.role === "user" ? "студент" : "агент"}
                </p>
                <p className="whitespace-pre-wrap break-words">{entry.text}</p>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Section title="Шаги инструментов" meta={`${events.length}`}>
        {events.length === 0 ? (
          <p className="text-muted-foreground">Агент не вызывал инструменты.</p>
        ) : (
          <ul className="max-h-48 space-y-1 overflow-auto pr-1">
            {events.map((event, index) => (
              <li key={`${event.name}-${index}`} className="font-mono text-[10px] leading-5">
                <span className="text-foreground">{event.name}</span>
                {event.detail ? (
                  <span className="text-muted-foreground"> — {event.detail}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Решение" meta={`${submission.files.length} файл(ов)`}>
        {submission.files.length === 0 ? (
          <p className="text-muted-foreground">Файлы не сохранены.</p>
        ) : (
          <div className="space-y-1">
            {submission.files.map((file) => (
              <details key={file.path} className="rounded-lg border border-border/60 bg-background">
                <summary className="cursor-pointer px-2 py-1 font-mono text-[11px]">
                  {file.path} · {file.content.length} символов
                </summary>
                <pre className="max-h-64 overflow-auto border-t border-border/60 p-2 font-mono text-[10px] leading-5">
                  {file.content}
                </pre>
              </details>
            ))}
          </div>
        )}
      </Section>

      {report.usage ? (
        <p className="text-[11px] text-muted-foreground">
          Токены: вход {report.usage.promptTokens} · ответ {report.usage.completionTokens} · кэш{" "}
          {report.usage.cacheHitTokens} · промахи {report.usage.cacheMissTokens}
        </p>
      ) : null}
    </div>
  );
}
