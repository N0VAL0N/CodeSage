"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CodeEditor } from "@/components/app/CodeEditor";
import { buttonVariants } from "@/components/ui/button";
import { categoryLabels, getTask, severityLabels, taskStepKey, taskXp } from "@/content/tasks";
import type { Task, TestResult } from "@/content/tasks/types";
import { getLearningSnapshot, recordCompletedStep } from "@/lib/client/progress";
import { runTaskTests } from "@/lib/sandbox/run";
import { cn } from "@/lib/utils";

const levels = [
  { id: "socratic", label: "Сократический", tone: "Отвечает только вопросом — ни строчки решения." },
  { id: "hint", label: "Подсказки", tone: "Даёт направление и место, но не решение." },
  { id: "explain", label: "Разбор", tone: "Объясняет решение по шагам после твоей попытки." },
] as const;

type LevelId = (typeof levels)[number]["id"];

type TaskWorkspaceProps = {
  taskId?: string;
  /** Сгенерированная задача приходит из localStorage, каталог — по `taskId`. */
  task?: Task;
  backHref?: string;
  backLabel?: string;
};

export function TaskWorkspace({ taskId, task: providedTask, backHref, backLabel }: TaskWorkspaceProps) {
  const task = useMemo(
    () => providedTask ?? (taskId ? getTask(taskId) : undefined),
    [providedTask, taskId],
  );
  const [code, setCode] = useState<Record<string, string>>(() =>
    task ? Object.fromEntries(task.files.map((file) => [file.path, file.content])) : {},
  );
  const [activePath, setActivePath] = useState(() => task?.entryFile ?? "");
  const [level, setLevel] = useState<LevelId>("socratic");
  const [hints, setHints] = useState(0);
  const [results, setResults] = useState<TestResult[] | null>(null);
  const [running, setRunning] = useState(false);
  const [reward, setReward] = useState<{ awarded: boolean; xp: number } | null>(null);

  if (!task) {
    return null;
  }

  const activeLevel = levels.find((item) => item.id === level) ?? levels[0];
  const passed = results?.filter((result) => result.status === "passed").length ?? 0;

  const finish = (next: TestResult[]) => {
    setResults(next);

    const allPassed = next.length > 0 && next.every((result) => result.status === "passed");
    if (!allPassed) {
      setReward(null);
      return;
    }

    // Зелёный прогон закрывает задачу: XP идёт в общий прогресс и стрик.
    // Ключ `task:<id>` не даёт начислить XP второй раз за ту же задачу.
    const key = taskStepKey(task.id);
    const alreadySolved = getLearningSnapshot().completedKeys.includes(key);
    const xp = taskXp(task.severity);
    recordCompletedStep({ key, xp });
    setReward({ awarded: !alreadySolved, xp });
  };

  const handleRun = async () => {
    setRunning(true);

    try {
      const files = task.files.map((file) => ({
        path: file.path,
        content: code[file.path] ?? file.content,
      }));

      if (task.generatedTests && task.generatedTests.length > 0) {
        const { runGeneratedTask } = await import("@/lib/sandbox/generated-run");
        finish(await runGeneratedTask(files, task.entryFile, task.generatedTests));
        return;
      }

      const source = code[task.entryFile] ?? task.files[0]?.content ?? "";
      finish(await runTaskTests(task, source));
    } catch (error) {
      setReward(null);
      setResults([
        {
          name: "Проверка",
          status: "failed",
          message: error instanceof Error ? error.message : String(error),
        },
      ]);
    } finally {
      setRunning(false);
    }
  };

  const handleReset = () => {
    setCode(Object.fromEntries(task.files.map((file) => [file.path, file.content])));
    setResults(null);
    setReward(null);
    setHints(0);
  };

  return (
    <div className="mx-auto w-full max-w-6xl">
      <Link
        href={backHref ?? `/tasks/${task.id}`}
        className="text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        {backLabel ?? "← К описанию задачи"}
      </Link>

      <div className="mt-5 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full border border-border px-2 py-0.5">
          {severityLabels[task.severity]}
        </span>
        <span className="text-muted-foreground">{categoryLabels[task.category]}</span>
        <span className="text-muted-foreground">· {task.minutes} мин</span>
      </div>

      <h1 className="mt-3 text-2xl font-semibold tracking-tight text-balance">{task.title}</h1>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0">
          <CodeEditor
            fileName={activePath || task.entryFile}
            value={code[activePath] ?? ""}
            onChange={(value) => setCode((current) => ({ ...current, [activePath]: value }))}
          />

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRun}
              disabled={running}
              className={cn(buttonVariants({ size: "lg" }), "h-10 px-5 disabled:opacity-60")}
            >
              {running ? "Выполняю…" : "Проверить"}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "h-10 px-5",
              )}
            >
              Вернуть исходник
            </button>
            {task.files.length > 1 ? (
              <div className="ml-auto flex gap-1">
                {task.files.map((file) => (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => setActivePath(file.path)}
                    className={cn(
                      "rounded-lg px-2 py-1 font-mono text-xs transition-colors",
                      file.path === activePath
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {file.path}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <aside className="flex min-w-0 flex-col gap-4">
          <div className="rounded-2xl border border-border/60">
            <div className="border-b border-border/60 px-4 py-3">
              <p className="text-sm font-medium">Наставник</p>
              <div className="mt-2 flex flex-wrap gap-1">
                {levels.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setLevel(item.id)}
                    className={cn(
                      "rounded-lg px-2 py-1 text-xs transition-colors",
                      item.id === level
                        ? "bg-muted font-medium text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-3 p-4 text-sm">
              <p className="rounded-xl bg-muted/50 p-3 leading-6">{task.question}</p>
              {task.hints.slice(0, hints).map((hint) => (
                <p key={hint} className="leading-6 text-muted-foreground">
                  {hint}
                </p>
              ))}
              {hints < task.hints.length ? (
                <button
                  type="button"
                  onClick={() => setHints(hints + 1)}
                  className="text-xs underline underline-offset-4"
                >
                  Следующая подсказка
                </button>
              ) : null}
              <p className="text-xs leading-5 text-muted-foreground">{activeLevel.tone}</p>
              <div>
                <label htmlFor="mentor-question" className="sr-only">
                  Свой вопрос наставнику
                </label>
                <textarea
                  id="mentor-question"
                  rows={2}
                  disabled
                  placeholder="Свободный вопрос"
                  className="w-full resize-none rounded-xl border border-border/60 bg-muted/30 p-3 text-xs leading-5 text-muted-foreground"
                />
                <p className="mt-2 text-xs leading-5 text-muted-foreground">
                  Пока офлайн: наставник задаёт вопросы и открывает подсказки из задачи.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-border/60 p-4">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm font-medium">Проверки</p>
              {results ? (
                <p className="text-xs text-muted-foreground">
                  {passed} из {results.length}
                </p>
              ) : null}
            </div>
            {results === null ? (
              <p className="mt-2 text-xs leading-5 text-muted-foreground">
                Нажми «Проверить», чтобы прогнать кейсы на текущем коде.
              </p>
            ) : (
              <ul className="mt-3 space-y-3 text-sm">
                {results.map((result) => (
                  <li key={result.name} className="flex gap-2">
                    <span
                      aria-hidden
                      className={cn(
                        "mt-1.5 size-1.5 shrink-0 rounded-full",
                        result.status === "passed" ? "bg-foreground/60" : "bg-destructive",
                      )}
                    />
                    <span className="min-w-0">
                      <span className={result.status === "failed" ? "text-destructive" : ""}>
                        {result.name}
                      </span>
                      {result.message ? (
                        <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                          {result.message}
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {results !== null && passed === results.length ? (
              <div className="mt-3 space-y-2">
                <p className="rounded-xl bg-muted/50 p-3 text-xs leading-5">
                  Все проверки зелёные. Теперь объясни своими словами, почему дефект возникал — это
                  и есть закрытие задачи.
                </p>
                {reward ? (
                  <p
                    role="status"
                    className="rounded-xl border border-border/60 p-3 text-xs leading-5"
                  >
                    {reward.awarded
                      ? `+${reward.xp} XP: задача засчитана в прогресс и стрик.`
                      : `Задача уже была засчитана раньше: XP за задачу начисляется один раз (+${reward.xp} XP).`}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        </aside>

      </div>
    </div>
  );
}
