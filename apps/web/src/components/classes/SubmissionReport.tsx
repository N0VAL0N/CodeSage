"use client";

import type { AssignmentFile } from "@/lib/classes/assignment-logic";
import type { SubmissionReport } from "@/lib/classes/test-results";
import { filesLabel } from "@/lib/client/plural";
import { cn } from "@/lib/utils";

/**
 * Полный отчёт по сдаче для преподавателя.
 *
 * Секции идут в порядке, в котором их удобно проверять: сначала итог тестов и
 * анти-чит, затем работа наставника (агента в режиме задания нет), и только
 * потом код решения. Длинные тексты свёрнуты в `<details>`, чтобы список работ
 * оставался читаемым.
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
  const attempts = report.attempts ?? [];
  const antiCheat = report.antiCheat;
  const mentor = report.mentor;

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(submission, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `submission-${submission.studentEmail}-${submission.submittedAt.slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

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
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={downloadJson}
            className="text-[11px] text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            скачать JSON
          </button>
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

        <Section
          title="Анти-чит"
          meta={antiCheat?.suspicious ? "есть сигналы" : "сигналов нет"}
        >
          {antiCheat ? (
            <div className="space-y-1">
              <p className="text-muted-foreground">
                В работе: {Math.max(1, Math.round(antiCheat.elapsedMs / 1000))} с · вставок{" "}
                {antiCheat.pasteCount} ({antiCheat.pasteChars} символов) · копирований{" "}
                {antiCheat.copyCount}
              </p>
              {antiCheat.suspicious ? (
                <ul className="list-inside list-disc text-destructive">
                  {antiCheat.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">
                  Подозрительных сигналов нет. Это эвристика, а не доказательство.
                </p>
              )}
            </div>
          ) : (
            <p className="text-muted-foreground">Клиент не прислал данные монитора.</p>
          )}
        </Section>

        <Section
          title="Наставник"
          meta={
            mentor
              ? `попыток ${mentor.attempts} · подсказка ${mentor.hintLevel}`
              : undefined
          }
        >
          {mentor ? (
            <div className="space-y-1">
              <p className="text-muted-foreground">
                Попыток на шаге: {mentor.attempts}, уровень подсказки: {mentor.hintLevel}.
                {mentor.exhausted
                  ? " Лимит подсказок исчерпан — дальше наставник может показать готовый код."
                  : ""}
              </p>
              {mentor.stepId ? (
                <p className="font-mono text-[10px] text-muted-foreground">шаг: {mentor.stepId}</p>
              ) : null}
              {mentor.hint ? (
                <p className="whitespace-pre-wrap break-words font-mono text-[10px] leading-5">
                  {mentor.hint}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-muted-foreground">Студент не обращался к наставнику.</p>
          )}
        </Section>

        {plan.length > 0 ? (
          <Section title="План наставника" meta={`${plan.length} шаг(ов)`}>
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
          </Section>
        ) : null}
      </div>


      <Section title="История попыток" meta={`${attempts.length}`}>
        {attempts.length === 0 ? (
          <p className="text-muted-foreground">История появится со следующей сдачи.</p>
        ) : (
          <ol className="space-y-1">
            {attempts.map((attempt, index) => (
              <li
                key={`${attempt.at}-${index}`}
                className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border/40 pb-1 last:border-b-0 last:pb-0"
              >
                <span className="font-medium">
                  #{index + 1} · {STATUS_LABEL[attempt.status] ?? attempt.status}
                </span>
                <span className="text-muted-foreground">
                  тесты {attempt.testsPassed}/{attempt.testsTotal} ·{" "}
                  {formatDate(attempt.at)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Section title="Диалог с наставником" meta={`${requests.length}`}>
        {requests.length === 0 ? (
          <p className="text-muted-foreground">Студент не обращался к наставнику.</p>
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
                  {entry.role === "user" ? "студент" : "наставник"}
                </p>
                <p className="whitespace-pre-wrap break-words">{entry.text}</p>
              </li>
            ))}
          </ol>
        )}
      </Section>

      {/* В учебном контуре инструментов нет: секция остаётся для старых отчётов. */}
      {events.length > 0 ? (
        <Section title="Шаги инструментов" meta={`${events.length}`}>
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
        </Section>
      ) : null}

      <Section title="Решение" meta={filesLabel(submission.files.length)}>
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
          Токены наставника: вход {report.usage.promptTokens} · ответ {report.usage.completionTokens} · кэш{" "}
          {report.usage.cacheHitTokens} · промахи {report.usage.cacheMissTokens}
        </p>
      ) : null}
    </div>
  );
}
