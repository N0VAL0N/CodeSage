"use client";

import { Button } from "@/components/ui/button";
import type { SubmissionState } from "@/hooks/use-assignment-submission";
import type { ProjectSession } from "@/lib/client/session-storage";
import { cn } from "@/lib/utils";

/**
 * Общие для полного и минималистичного режимов баннеры над воркспейсом:
 * задание класса с кнопкой сдачи, результаты скрытых тестов и истёкшая сессия.
 * Чистая разметка: состояние сдачи приходит из `useAssignmentSubmission`.
 */
export function SessionBanners({
  assignment,
  submissionLocked,
  submitState,
  canSubmit,
  onSubmit,
  expired,
}: {
  assignment: ProjectSession["assignment"];
  submissionLocked: boolean;
  submitState: SubmissionState;
  canSubmit: boolean;
  onSubmit: () => void;
  expired: boolean;
}) {
  return (
    <>
      {assignment ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/40 px-3 py-2">
          <p className="min-w-0 text-xs leading-5">
            Задание: <span className="font-medium">{assignment.title}</span> · {assignment.className} ·{" "}
            {assignment.allowCreateFiles ? "новые файлы разрешены" : "только существующие файлы"}
            {submissionLocked ? " · работа принята, пересдача запрещена" : ""}
          </p>
          <div className="flex min-w-0 items-center gap-3">
            {submitState.message ? (
              <span
                role="status"
                className={cn(
                  "min-w-0 truncate text-[11px]",
                  submitState.error ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {submitState.message}
              </span>
            ) : null}
            <Button size="sm" onClick={onSubmit} disabled={submitState.busy || !canSubmit || submissionLocked}>
              {submissionLocked ? "Сдано" : submitState.busy ? "Сдаю…" : "Сдать задание"}
            </Button>
          </div>
        </div>
      ) : null}

      {submitState.tests.length > 0 ? (
        <ul className="mt-2 space-y-1 rounded-xl border border-border/60 px-3 py-2 text-[11px] leading-5">
          {submitState.tests.map((test) => (
            <li key={test.name} className="flex flex-wrap gap-2">
              <span
                className={cn(
                  "font-medium",
                  test.status === "passed" ? "text-foreground" : "text-destructive",
                )}
              >
                {test.status === "passed" ? "✓" : "✕"} {test.name}
              </span>
              {test.message ? <span className="text-muted-foreground">{test.message}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {expired ? (
        <div className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm leading-6 text-destructive">
          Сессия не найдена: сервер не смог восстановить проект из локального снапшота (его нет в
          localStorage этого браузера). Загрузи проект заново — скелет соберётся из тех же файлов.
        </div>
      ) : null}
    </>
  );
}
