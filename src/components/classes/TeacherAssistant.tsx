"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";

import { CodeEditor } from "@/components/app/CodeEditor";
import { Button } from "@/components/ui/button";
import { parseStarterFileDraft } from "@/lib/classes/assignment-logic";
import { cn } from "@/lib/utils";

/**
 * Помощник преподавателя: диалог с генератором задания и редактор черновика.
 *
 * Страница класса решает две задачи: сгенерировать задачу по описанию и
 * сохранить её в `assignments` этого класса. Роль проверяет сервер
 * (`/api/lessons/generate` и `/api/assignments`), клиент лишь показывает
 * честный отказ, если пользователь не преподаватель.
 */

interface ClassInfo {
  id: string;
  name: string;
  role: "teacher" | "student";
}

interface GeneratedTask {
  title: string;
  description: string;
  code: string;
  tests: string;
  files?: Array<{ path: string; content: string }>;
  testCases?: Array<{ name: string; code: string }>;
  entryFile?: string;
  language?: string;
}

interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
}

type LoadState = "loading" | "ready" | "guest" | "forbidden" | "error";

const FIELD =
  "w-full rounded-lg border border-border/60 bg-background px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50";

export function TeacherAssistant({ classId }: { classId: string }) {
  const [state, setState] = useState<LoadState>("loading");
  const [classInfo, setClassInfo] = useState<ClassInfo | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [task, setTask] = useState<GeneratedTask | null>(null);
  const [filePath, setFilePath] = useState("src/App.tsx");
  const [allowCreateFiles, setAllowCreateFiles] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const seqRef = useRef(0);

  const append = useCallback((role: ChatMessage["role"], text: string) => {
    setMessages((previous) => [...previous, { id: (seqRef.current += 1), role, text }]);
  }, []);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch("/api/classes", { cache: "no-store" });

        if (cancelled) return;
        if (response.status === 401) {
          setState("guest");
          return;
        }

        const data = (await response.json()) as { classes?: ClassInfo[]; error?: string };
        if (!response.ok) {
          setError(data.error ?? "Не удалось загрузить класс.");
          setState("error");
          return;
        }

        const found = (data.classes ?? []).find((item) => item.id === classId);
        if (!found || found.role !== "teacher") {
          setState("forbidden");
          return;
        }

        setClassInfo(found);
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

  async function generate(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();

    const prompt = input.trim();
    if (!prompt || generating) return;

    append("user", prompt);
    setInput("");
    setGenerating(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch("/api/lessons/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, classId }),
      });
      const data = (await response.json()) as { task?: GeneratedTask; error?: string };

      if (!response.ok || !data.task) {
        const message = data.error ?? "Не удалось сгенерировать задание.";
        setError(message);
        append("assistant", message);
        return;
      }

      setTask(data.task);
      setFilePath("src/App.tsx");
      setAllowCreateFiles(false);
      setSaved(false);
      append(
        "assistant",
        `Черновик «${data.task.title}» готов. Проверьте код, тесты и сохраните в класс.`,
      );
    } catch {
      const message = "Сеть недоступна: проверьте соединение.";
      setError(message);
      append("assistant", message);
    } finally {
      setGenerating(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!task || saving) return;

    setSaving(true);
    setError(null);
    setNotice(null);

    const draft =
      task.files && task.files.length > 0
        ? task.files.map((file) => `=== ${file.path}\n${file.content}`).join("\n\n")
        : task.code.includes("=== ")
          ? task.code
          : `=== ${filePath}\n${task.code}`;
    const starter = parseStarterFileDraft(draft);

    if (!starter.ok) {
      setError(starter.error);
      setSaving(false);
      return;
    }

    const hiddenTests =
      task.testCases && task.testCases.length > 0
        ? task.testCases.map((test) => test.code)
        : task.tests
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean);

    try {
      const response = await fetch("/api/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classId,
          title: task.title,
          description: task.description,
          stack: task.language,
          starterFiles: starter.value,
          hiddenTests,
          allowCreateFiles,
        }),
      });
      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        setError(data.error ?? "Не удалось сохранить задание.");
        return;
      }

      setNotice(
        `Задание «${task.title}» сохранено. Скрытых тестов: ${hiddenTests.length}.`,
      );
      setSaved(true);
      append("assistant", "Задание сохранено в класс — студенты увидят его в разделе «Классы».");
    } catch {
      setError("Сеть недоступна: проверьте соединение.");
    } finally {
      setSaving(false);
    }
  }


  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <header>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">Класс</p>
          <Link
            href="/classes"
            className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            ← Все классы
          </Link>
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Помощник преподавателя</h1>
        <p className="mt-3 max-w-2xl text-muted-foreground">
          Опишите тему — генератор вернёт черновик задания с намеренной ошибкой и скрытыми
          тестами. Проверьте код и сохраните его в класс: студент увидит задание в песочнице.
        </p>
        {classInfo ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Сохранение в класс: <span className="font-medium text-foreground">{classInfo.name}</span>
          </p>
        ) : null}
      </header>

      {error ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {notice ? (
        <p role="status" className="rounded-lg border border-border/60 bg-muted px-3 py-2 text-sm">
          {notice}
        </p>
      ) : null}

      {state === "loading" ? (
        <p className="text-sm text-muted-foreground">Проверяем доступ к классу…</p>
      ) : null}

      {state === "guest" ? (
        <div className="rounded-xl border border-border/60 p-4 text-sm text-muted-foreground">
          <p className="text-foreground">Помощник доступен после входа.</p>
          <p className="mt-1">Войдите как преподаватель класса, чтобы генерировать задания.</p>
          <div className="mt-3 flex gap-3">
            <Link href="/login" className="text-foreground underline underline-offset-4">
              Войти
            </Link>
            <Link href="/register" className="text-foreground underline underline-offset-4">
              Создать аккаунт
            </Link>
          </div>
        </div>
      ) : null}

      {state === "forbidden" ? (
        <div className="rounded-xl border border-border/60 p-4 text-sm text-muted-foreground">
          <p className="text-foreground">Этот класс недоступен для генерации заданий.</p>
          <p className="mt-1">Открыть помощника может только преподаватель класса.</p>
          <Link href="/classes" className="mt-3 inline-block text-foreground underline underline-offset-4">
            Вернуться к классам
          </Link>
        </div>
      ) : null}

      {state === "error" ? (
        <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
          Повторить
        </Button>
      ) : null}

      {state === "ready" ? (
        <div className="grid min-h-0 gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <section className="flex min-h-[32rem] flex-col rounded-2xl border border-border/60">
            <div className="border-b border-border/60 px-4 py-3">
              <h2 className="text-sm font-medium">Генератор задания</h2>
              <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                Опишите тему, уровень и что студент должен исправить.
              </p>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {messages.length === 0 ? (
                <div className="space-y-2 text-xs leading-5 text-muted-foreground">
                  <p>
                    Например: «Задача на пересчёт корзины: функция total должна учитывать
                    скидку, в стартовом коде ошибка».
                  </p>
                  <p>Модель вернёт один файл и 1–3 синхронных теста с expect.</p>
                </div>
              ) : null}

              {messages.map((message) => (
                <div
                  key={message.id}
                  className={cn(
                    "max-w-[95%] rounded-xl border px-3 py-2 text-xs leading-5",
                    message.role === "user"
                      ? "ml-auto border-border/60 bg-background"
                      : "border-border/40 bg-muted/60",
                  )}
                >
                  <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                    {message.role === "user" ? "вы" : "генератор"}
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words">{message.text}</p>
                </div>
              ))}

              {generating ? (
                <p role="status" className="text-xs text-muted-foreground">
                  Генерирую черновик…
                </p>
              ) : null}
            </div>

            <form onSubmit={generate} className="flex gap-2 border-t border-border/60 p-3">
              <input
                value={input}
                onChange={(event) => setInput(event.target.value)}
                maxLength={600}
                placeholder="Тема задания…"
                aria-label="Тема задания"
                className={FIELD}
                disabled={generating}
              />
              <Button type="submit" size="sm" disabled={generating || input.trim().length < 5}>
                {generating ? "…" : "→"}
              </Button>
            </form>
          </section>

          <section className="flex min-h-[32rem] flex-col rounded-2xl border border-border/60">
            {task ? (
              <form onSubmit={save} className="flex flex-col gap-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-medium">Черновик задания</h2>
                  <p className="text-[11px] text-muted-foreground">
                    Скрытые тесты студенту не видны
                  </p>
                </div>

                <label htmlFor="draft-title" className="text-xs font-medium">
                  Название
                </label>
                <input
                  id="draft-title"
                  value={task.title}
                  onChange={(event) => setTask({ ...task, title: event.target.value })}
                  maxLength={80}
                  className={FIELD}
                  required
                />

                <label htmlFor="draft-description" className="text-xs font-medium">
                  Что проверить
                </label>
                <textarea
                  id="draft-description"
                  value={task.description}
                  onChange={(event) => setTask({ ...task, description: event.target.value })}
                  rows={2}
                  maxLength={600}
                  className={FIELD}
                />

                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="draft-path" className="text-xs font-medium">
                      Файл задания
                    </label>
                    <input
                      id="draft-path"
                      value={filePath}
                      onChange={(event) => setFilePath(event.target.value)}
                      maxLength={160}
                      className={`${FIELD} font-mono text-xs`}
                    />
                  </div>
                  <label className="flex items-center gap-2 pb-2 text-xs">
                    <input
                      type="checkbox"
                      checked={allowCreateFiles}
                      onChange={(event) => setAllowCreateFiles(event.target.checked)}
                    />
                    Разрешить новые файлы
                  </label>
                </div>

                <div className="min-h-[18rem]">
                  <CodeEditor
                    fileName={filePath || "src/App.tsx"}
                    value={task.code}
                    onChange={(code) => setTask({ ...task, code })}
                  />
                </div>

                <label htmlFor="draft-tests" className="text-xs font-medium">
                  Скрытые тесты — по одному в строке
                </label>
                <textarea
                  id="draft-tests"
                  value={task.tests}
                  onChange={(event) => setTask({ ...task, tests: event.target.value })}
                  rows={3}
                  className={`${FIELD} font-mono text-xs leading-5`}
                  placeholder="expect(add(1, 2)).toBe(3)"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] leading-5 text-muted-foreground">
                    Тесты исполняются на сервере при сдаче: провал не засчитывает работу.
                  </p>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={saving || saved || task.title.trim().length < 3}
                  >
                    {saved ? "Сохранено" : saving ? "Сохраняю…" : "Сохранить в класс"}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-center text-sm leading-6 text-muted-foreground">
                Опишите задание в чате слева, чтобы увидеть черновик кода и тестов.
              </div>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}

