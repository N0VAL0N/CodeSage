"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { SubmissionReportView } from "@/components/classes/SubmissionReport";
import { useProjectAnalyze } from "@/hooks/use-project-analyze";
import type { SubmissionReport } from "@/lib/classes/test-results";
import { parseStarterFileDraft } from "@/lib/classes/assignment-logic";
import { fetchClasses } from "@/lib/client/classes";
import { setProjectSource } from "@/lib/client/project-source";
import { saveProjectRecord, touchProject } from "@/lib/client/projects";
import { saveProjectSession } from "@/lib/client/session-storage";

/**
 * Задания класса: преподаватель создаёт, студент открывает в воркспейсе и сдаёт.
 *
 * Страница статическая, поэтому «кто я» и роли решает сервер: панель только
 * показывает то, что вернули `/api/classes` и `/api/assignments`. Скрытые тесты
 * в этот компонент не попадают — сервер отдаёт их лишь преподавателю.
 */

interface ClassItem {
  id: string;
  name: string;
  role: "teacher" | "student";
}

interface AssignmentItem {
  id: string;
  classId: string;
  className: string;
  title: string;
  description: string | null;
  stack: string;
  allowCreateFiles: boolean;
  allowMultipleSubmissions: boolean;
  files: number;
  tests: number;
  role: "teacher" | "student";
  submitted: boolean;
  submittedAt: string | null;
  locked?: boolean;
  lastStatus?: string | null;
  submittedCount?: number;
  students?: number;
}

interface StarterFile {
  path: string;
  content: string;
}

interface AssignmentDetail extends AssignmentItem {
  starterFiles: StarterFile[];
}

interface SubmissionItem {
  id: string;
  studentId: string;
  studentName: string | null;
  studentEmail: string;
  status: string;
  passed: boolean;
  files: number;
  testsPassed: number;
  testsTotal: number;
  submittedAt: string;
}

interface SubmissionReportResponse {
  id: string;
  studentId: string;
  studentName: string | null;
  studentEmail: string;
  status: string;
  passed: boolean;
  files: StarterFile[];
  testsPassed: number;
  testsTotal: number;
  submittedAt: string;
  report: SubmissionReport;
}

type LoadState = "loading" | "ready" | "guest" | "error";

const FIELD =
  "w-full rounded-lg border border-border/60 bg-background px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50";

const STARTER_PLACEHOLDER = `=== src/App.tsx
export default function App() {
  const total = 0; // найди ошибку
  return <div>{total}</div>;
}`;

function formatDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("ru-RU");
}

export function AssignmentsPanel() {
  const router = useRouter();
  const { analyze, isRunning, error: analyzeError } = useProjectAnalyze();

  const [state, setState] = useState<LoadState>("loading");
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [items, setItems] = useState<AssignmentItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [startingId, setStartingId] = useState<string | null>(null);

  const [classId, setClassId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [starterDraft, setStarterDraft] = useState("");
  const [hiddenDraft, setHiddenDraft] = useState("");
  const [allowCreateFiles, setAllowCreateFiles] = useState(false);

  const [openSubmissions, setOpenSubmissions] = useState<Record<string, SubmissionItem[] | null>>({});
  const [reports, setReports] = useState<Record<string, SubmissionReportResponse | null>>({});
  const [reportBusy, setReportBusy] = useState<string | null>(null);

  const load = useCallback(async (): Promise<{
    state: LoadState;
    classes: ClassItem[];
    items: AssignmentItem[];
    error: string | null;
  }> => {
    const [classesData, assignmentsResponse] = await Promise.all([
      fetchClasses(),
      fetch("/api/assignments", { cache: "no-store" }),
    ]);

    if (classesData.state === "guest" || assignmentsResponse.status === 401) {
      return { state: "guest", classes: [], items: [], error: null };
    }

    const assignmentsData = (await assignmentsResponse.json()) as {
      assignments?: AssignmentItem[];
      error?: string;
    };

    if (classesData.state === "error" || !assignmentsResponse.ok) {
      return {
        state: "error",
        classes: [],
        items: [],
        error: classesData.error ?? assignmentsData.error ?? "Не удалось загрузить задания.",
      };
    }

    return {
      state: "ready",
      // Создавать задания может только преподаватель: студенту форма не нужна.
      classes: classesData.classes.filter((item) => item.role === "teacher"),
      items: assignmentsData.assignments ?? [],
      error: null,
    };
  }, []);

  const apply = useCallback((result: Awaited<ReturnType<typeof load>>) => {
    setClasses(result.classes);
    setItems(result.items);
    setError(result.error);
    setState(result.state);

    if (result.state === "ready") {
      setClassId((current) => current || result.classes[0]?.id || "");
    }
  }, []);

  const refresh = useCallback(async () => {
    apply(await load());
  }, [apply, load]);

  useEffect(() => {
    let cancelled = false;

    // setState — только в колбэке промиса: синхронный setState в эффекте даёт
    // каскадный рендер, и правило `react-hooks/set-state-in-effect` это ловит.
    void load()
      .then((result) => {
        if (!cancelled) apply(result);
      })
      .catch(() => {
        if (cancelled) return;
        setError("Сеть недоступна: проверьте соединение.");
        setState("error");
      });

    return () => {
      cancelled = true;
    };
  }, [apply, load]);

  async function createAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const starter = parseStarterFileDraft(starterDraft);
    if (!starter.ok) {
      setError(starter.error);
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const hiddenTests = hiddenDraft
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0);

      const response = await fetch("/api/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classId,
          title,
          description,
          stack: "typescript",
          starterFiles: starter.value,
          hiddenTests,
          allowCreateFiles,
        }),
      });
      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        setError(data.error ?? "Не удалось создать задание.");
        return;
      }

      setNotice(`Задание «${title.trim()}» создано.`);
      setTitle("");
      setDescription("");
      setStarterDraft("");
      setHiddenDraft("");
      setAllowCreateFiles(false);
      await refresh();
    } catch {
      setError("Сеть недоступна: проверьте соединение.");
    } finally {
      setBusy(false);
    }
  }

  async function startAssignment(item: AssignmentItem) {
    setStartingId(item.id);
    setError(null);
    setNotice(null);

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
        locked: item.locked === true,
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

  async function toggleSubmissions(item: AssignmentItem) {
    if (openSubmissions[item.id]) {
      setOpenSubmissions((previous) => ({ ...previous, [item.id]: null }));
      return;
    }

    setError(null);

    try {
      const response = await fetch(`/api/assignments/${item.id}/submission`, { cache: "no-store" });
      const data = (await response.json()) as { submissions?: SubmissionItem[]; error?: string };

      if (!response.ok) {
        setError(data.error ?? "Не удалось загрузить работы.");
        return;
      }

      setOpenSubmissions((previous) => ({ ...previous, [item.id]: data.submissions ?? [] }));
    } catch {
      setError("Сеть недоступна: проверьте соединение.");
    }
  }

  async function toggleReport(item: AssignmentItem, submission: SubmissionItem) {
    const key = `${item.id}:${submission.id}`;

    if (reports[key]) {
      setReports((previous) => ({ ...previous, [key]: null }));
      return;
    }

    setReportBusy(key);
    setError(null);

    try {
      const response = await fetch(
        `/api/assignments/${item.id}/submission/${submission.id}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        submission?: SubmissionReportResponse;
        error?: string;
      };

      if (!response.ok || !data.submission) {
        setError(data.error ?? "Не удалось загрузить отчёт.");
        return;
      }

      setReports((previous) => ({ ...previous, [key]: data.submission ?? null }));
    } catch {
      setError("Сеть недоступна: проверьте соединение.");
    } finally {
      setReportBusy(null);
    }
  }

  if (state === "guest") {
    return (
      <div className="rounded-xl border border-border/60 p-4 text-sm text-muted-foreground">
        Задания класса доступны после входа. Гость работает без группы.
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

      {analyzeError ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {analyzeError}
        </p>
      ) : null}

      {notice ? (
        <p role="status" className="rounded-lg border border-border/60 bg-muted px-3 py-2 text-sm">
          {notice}
        </p>
      ) : null}

      {state === "loading" ? <p className="text-sm text-muted-foreground">Загружаем задания…</p> : null}

      {state === "ready" && items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
          Заданий пока нет. Преподаватель создаёт их здесь, студент получает их после входа по коду класса.
        </p>
      ) : null}

      {items.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.id} className="rounded-xl border border-border/60 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">{item.title}</p>
                <p className="text-xs text-muted-foreground">
                  {item.className} · файлов: {item.files} · скрытых тестов: {item.tests}
                </p>
              </div>

              {item.description ? (
                <p className="mt-1 text-sm leading-5 text-muted-foreground">{item.description}</p>
              ) : null}

              <p className="mt-2 text-[11px] text-muted-foreground">
                {item.allowCreateFiles ? "Создавать файлы разрешено" : "Только правки существующих файлов"}
                {item.role === "student"
                  ? item.submitted
                    ? ` · сдано ${formatDate(item.submittedAt)}`
                    : item.lastStatus === "failed"
                      ? " · тесты не прошли — сдайте снова"
                      : " · ещё не сдано"
                  : ` · принято ${item.submittedCount ?? 0} из ${item.students ?? 0}`}
              </p>

              <div className="mt-2 flex flex-wrap items-center gap-3">
                {item.role === "student" ? (
                  <Button
                    size="sm"
                    onClick={() => void startAssignment(item)}
                    disabled={startingId === item.id || isRunning || item.files === 0}
                  >
                    {startingId === item.id || isRunning
                      ? "Открываю…"
                      : item.submitted
                        ? "Открыть снова"
                        : "Начать"}
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => void toggleSubmissions(item)}>
                    {openSubmissions[item.id] ? "Скрыть работы" : "Сдачи"}
                  </Button>
                )}
              </div>

              {openSubmissions[item.id] ? (
                openSubmissions[item.id]!.length > 0 ? (
                  <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                    {openSubmissions[item.id]!.map((submission) => {
                      const reportKey = `${item.id}:${submission.id}`;
                      const report = reports[reportKey];

                      return (
                        <li
                          key={submission.id}
                          className="rounded-lg bg-muted/50 px-2 py-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-foreground">
                              {submission.studentName ?? submission.studentEmail}
                            </span>
                            <span>
                              {submission.status === "failed"
                                ? "тесты не пройдены"
                                : submission.status === "passed"
                                  ? "принято"
                                  : "сдано"}{" "}
                              · тесты {submission.testsPassed}/{submission.testsTotal} · файлов:{" "}
                              {submission.files} · {formatDate(submission.submittedAt)}
                            </span>
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => void toggleReport(item, submission)}
                              disabled={reportBusy === reportKey}
                            >
                              {reportBusy === reportKey
                                ? "Загружаю…"
                                : report
                                  ? "Скрыть отчёт"
                                  : "Отчёт"}
                            </Button>
                          </div>

                          {report ? <SubmissionReportView submission={report} /> : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">Пока никто не сдал.</p>
                )
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {classes.length > 0 ? (
        <form onSubmit={createAssignment} className="flex flex-col gap-2 rounded-xl border border-border/60 p-4">
          <p className="text-sm font-medium">Новое задание</p>
          <p className="text-xs leading-5 text-muted-foreground">
            Стартовые файлы открываются у студента в песочнице. Маркер <code>=== путь</code> начинает
            новый файл; без маркеров весь текст станет <code>src/App.tsx</code>. Скрытые тесты студенту
            не видны.
          </p>

          <label htmlFor="assignment-class" className="mt-2 text-xs font-medium">
            Класс
          </label>
          <select
            id="assignment-class"
            value={classId}
            onChange={(event) => setClassId(event.target.value)}
            className={FIELD}
            required
          >
            {classes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>

          <label htmlFor="assignment-title" className="text-xs font-medium">
            Название
          </label>
          <input
            id="assignment-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={80}
            placeholder="Починить пересчёт корзины"
            required
            className={FIELD}
          />

          <label htmlFor="assignment-description" className="text-xs font-medium">
            Что проверить (необязательно)
          </label>
          <textarea
            id="assignment-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={2}
            maxLength={600}
            className={FIELD}
          />

          <label htmlFor="assignment-files" className="text-xs font-medium">
            Стартовые файлы
          </label>
          <textarea
            id="assignment-files"
            value={starterDraft}
            onChange={(event) => setStarterDraft(event.target.value)}
            rows={7}
            placeholder={STARTER_PLACEHOLDER}
            className={`${FIELD} font-mono text-xs leading-5`}
          />

          <label htmlFor="assignment-tests" className="text-xs font-medium">
            Скрытые тесты — по одному в строке (необязательно)
          </label>
          <textarea
            id="assignment-tests"
            value={hiddenDraft}
            onChange={(event) => setHiddenDraft(event.target.value)}
            rows={3}
            placeholder="expect(total({ items: [] })).toBe(0)"
            className={`${FIELD} font-mono text-xs leading-5`}
          />

          <label className="mt-1 flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={allowCreateFiles}
              onChange={(event) => setAllowCreateFiles(event.target.checked)}
            />
            Разрешить агенту создавать новые файлы в задании
          </label>

          <div className="mt-2">
            <Button
              type="submit"
              size="sm"
              disabled={busy || title.trim().length < 3 || classId.length === 0}
            >
              {busy ? "Создаю…" : "Создать задание"}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

