"use client";

import { useCallback, useState } from "react";

import type { IdeEngineApi } from "@/hooks/use-ide-engine";
import type { useAssignmentMonitor } from "@/hooks/use-assignment-monitor";
import { getAgentReportSnapshot } from "@/lib/client/agent-report";
import { filesLabel } from "@/lib/client/plural";
import { saveProjectSession, type ProjectSession } from "@/lib/client/session-storage";
import { getWorkPlanSnapshot } from "@/lib/client/work-plan";
import type { HiddenTestResult } from "@/lib/classes/test-results";

/**
 * Сдача задания класса: снимок файлов песочницы плюс отчёт наставника.
 *
 * В режиме задания агента нет, поэтому в отчёт идёт работа наставника (его
 * диалог, токены и уровень подсказки) и сигналы анти-чита. Тесты исполняет
 * сервер, клиент их не видит. Вынесено из `ProjectSessionView`, чтобы страница
 * воркспейса не держала сетевой поток и статус сдачи.
 */

export interface SubmissionState {
  busy: boolean;
  message: string | null;
  error: boolean;
  tests: HiddenTestResult[];
}

const EMPTY_SUBMISSION: SubmissionState = { busy: false, message: null, error: false, tests: [] };

export function useAssignmentSubmission({
  session,
  ide,
  monitor,
}: {
  session: ProjectSession;
  ide: Pick<IdeEngineApi, "files" | "readFile">;
  monitor: ReturnType<typeof useAssignmentMonitor>;
}) {
  const assignment = session.assignment;
  const [submitState, setSubmitState] = useState<SubmissionState>(EMPTY_SUBMISSION);
  // Принятая работа без права пересдачи блокирует кнопку до перезагрузки.
  const [submitLocked, setSubmitLocked] = useState(false);
  const submissionLocked = submitLocked || assignment?.locked === true;

  const submit = useCallback(async () => {
    if (!assignment) return;

    setSubmitState({ busy: true, message: null, error: false, tests: [] });

    try {
      const files = await Promise.all(
        ide.files.map(async (path) => ({ path, content: await ide.readFile(path) })),
      );
      const report = getAgentReportSnapshot(session.sessionId);
      const payload = {
        plan: getWorkPlanSnapshot(session.sessionId),
        requests: report.requests,
        events: report.events,
        usage: report.usage,
        mentor: report.mentor,
        antiCheat: monitor.getSummary(),
      };

      const response = await fetch(`/api/assignments/${assignment.id}/submission`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files, report: payload }),
      });
      const data = (await response.json()) as {
        error?: string;
        code?: string;
        passed?: boolean;
        status?: string;
        tests?: HiddenTestResult[];
      };

      if (!response.ok) {
        if (data.code === "locked") setSubmitLocked(true);
        setSubmitState({
          busy: false,
          message: data.error ?? "Не удалось сдать работу: попробуйте ещё раз.",
          error: true,
          tests: Array.isArray(data.tests) ? data.tests : [],
        });
        return;
      }

      const tests = Array.isArray(data.tests) ? data.tests : [];
      const passed = tests.filter((test) => test.status === "passed").length;
      const locked = assignment.allowMultipleSubmissions === false;
      if (locked) {
        setSubmitLocked(true);
        // Перезагрузка не должна снова включать кнопку: сервер всё равно
        // ответит 409, но честнее показать блокировку сразу.
        saveProjectSession({ ...session, assignment: { ...assignment, locked: true } });
      }

      setSubmitState({
        busy: false,
        message:
          tests.length > 0
            ? `Работа сдана: ${filesLabel(files.length)}, скрытые тесты ${passed}/${tests.length}.` +
              (locked ? " Повторная сдача запрещена преподавателем." : "")
            : `Работа сдана: ${filesLabel(files.length)}.` +
              (locked ? " Повторная сдача запрещена преподавателем." : " Повторная сдача перезапишет решение."),
        error: false,
        tests,
      });
    } catch {
      setSubmitState({
        busy: false,
        message: "Сеть недоступна: проверьте соединение.",
        error: true,
        tests: [],
      });
    }
  }, [assignment, ide, monitor, session]);

  return { submitState, submissionLocked, submit };
}
