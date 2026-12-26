"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { SelectMenu } from "@/components/ui/select-menu";
import {
  ASSIGNMENT_STACKS,
  DEFAULT_ASSIGNMENT_STACK,
  parseStarterFileDraft,
  type AssignmentStack,
} from "@/lib/classes/assignment-logic";
import {
  DEFAULT_TASK_DIFFICULTY,
  TASK_DIFFICULTIES,
  type GeneratedLesson,
  type TaskDifficulty,
} from "@/lib/classes/task-generation";
import { fetchClasses, type ClassSummary } from "@/lib/client/classes";
import { cn } from "@/lib/utils";

interface ChatLine {
  id: number;
  role: "user" | "assistant";
  text: string;
}

const FIELD =
  "w-full rounded-lg border border-border/60 bg-background px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50";

const STARTER_PLACEHOLDER = `=== src/task.ts
export function total(items: number[]) {
  let sum = 0;
  // намеренная ошибка
  return sum;
}`;

/**
 * Конструктор задания: обязательные поля, кастомные списки и генератор-агент.
 *
 * Агент подставляет черновик прямо в форму — преподаватель проверяет и правит,
 * а не копирует код из чата. Сохранение идёт в тот же `/api/assignments`, что и
 * раньше, поэтому скрытые тесты по-прежнему не покидают сервер.
 */
export function AssignmentComposer({ classId }: { classId: string }) {
  const router = useRouter();
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "guest" | "error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);

  const [targetClass, setTargetClass] = useState(classId);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [stack, setStack] = useState<AssignmentStack>(DEFAULT_ASSIGNMENT_STACK);
  const [starterDraft, setStarterDraft] = useState("");
  const [hiddenDraft, setHiddenDraft] = useState("");
  const [allowCreateFiles, setAllowCreateFiles] = useState(false);
  const [allowMultipleSubmissions, setAllowMultipleSubmissions] = useState(false);

  const [prompt, setPrompt] = useState("");
  const [difficulty, setDifficulty] = useState<TaskDifficulty>(DEFAULT_TASK_DIFFICULTY);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [generating, setGenerating] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void fetchClasses().then((result) => {
      if (cancelled) return;
      if (result.state === "guest") {
        setLoadState("guest");
        return;
      }
      if (result.state === "error") {
        setLoadState("error");
        setLoadError(result.error);
        return;
      }

      const teacherClasses = result.classes.filter((item) => item.role === "teacher");
      setClasses(teacherClasses);
      setTargetClass((current) => current || teacherClasses[0]?.id || "");
      setLoadState("ready");
    });

    return () => {
      cancelled = true;
    };
  }, []);

  function append(role: ChatLine["role"], text: string) {
    setChat((previous) => [...previous, { id: previous.length + 1, role, text }]);
  }

  async function generateWithAgent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = prompt.trim();
    if (text.length < 5 || generating || !targetClass) return;

    append("user", text);
    setPrompt("");
    setGenerating(true);
    setAgentError(null);
    setNotice(null);

    try {
      const response = await fetch("/api/lessons/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: text, classId: targetClass, difficulty, language: stack }),
      });
      const data = (await response.json()) as { task?: GeneratedLesson; error?: string };

      if (!response.ok || !data.task) {
        const message = data.error ?? "Не удалось сгенерировать задание.";
        setAgentError(message);
        append("assistant", message);
        return;
      }

      const task = data.task;
      setTitle(task.title);
      setDescription(task.description);
      setStarterDraft(task.files.map((file) => `=== ${file.path}\n${file.content}`).join("\n\n"));
      setHiddenDraft(task.testCases.map((test) => test.code).join("\n"));
      if (task.language === "javascript" || task.language === "typescript" || task.language === "react") {
        setStack(task.language);
      }
      append("assistant", `Черновик «${task.title}» подставлен в форму. Проверьте код и тесты.`);
    } catch {
      const message = "Сеть недоступна: проверьте соединение.";
      setAgentError(message);
      append("assistant", message);
    } finally {
      setGenerating(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const starter = parseStarterFileDraft(starterDraft);
    if (!starter.ok) {
      setError(starter.error);
      return;
    }
    if (starter.value.length === 0) {
      setError("Добавьте хотя бы один стартовый файл.");
      return;
    }

    const hiddenTests = hiddenDraft
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (hiddenTests.length === 0) {
      setError("Добавьте хотя бы один скрытый тест.");
      return;
    }

    setSaving(true);

    try {
      const response = await fetch("/api/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classId: targetClass,
          title,
          description,
          stack,
          starterFiles: starter.value,
          hiddenTests,
          allowCreateFiles,
          allowMultipleSubmissions,
        }),
      });
      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        setError(data.error ?? "Не удалось создать задание.");
        return;
      }

      setNotice(`Задание «${title.trim()}» создано.`);
      router.push(`/classes/${targetClass}`);
      router.refresh();
    } catch {
      setError("Сеть недоступна: проверьте соединение.");
    } finally {
      setSaving(false);
    }
  }

  if (loadState === "loading") {
    return <p className="text-sm text-muted-foreground">Проверяем доступ к классам…</p>;
  }

  if (loadState === "guest") {
    return (
      <div className="rounded-xl border border-border/60 p-4 text-sm text-muted-foreground">
        Создавать задания может только преподаватель после входа.
      </div>
    );
  }

  if (loadState === "error") {
    return (
      <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
        {loadError ?? "Не удалось загрузить классы."}
      </p>
    );
  }

  if (classes.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
        Сначала создайте класс на странице{" "}
        <Link href="/classes" className="text-foreground underline underline-offset-4">
          «Классы»
        </Link>
        .
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <header>
        <Link
          href={`/classes/${classId}`}
          className="text-xs text-muted-foreground underline-offset-4 hover:underline"
        >
          ← К классу
        </Link>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Новое задание</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Название, стек, стартовый код и скрытые тесты обязательны. Агент может собрать черновик
          по описанию — его всё равно нужно проверить.
        </p>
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

      <section className="rounded-2xl border border-border/60 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium">Агент-генератор</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Опишите тему и что студент должен исправить. Черновик появится в форме ниже.
            </p>
          </div>
          <span className="rounded-full border border-border/60 px-2 py-0.5 text-[11px] text-muted-foreground">
            без списания квоты
          </span>
        </div>

        {chat.length > 0 ? (
          <div className="mt-3 max-h-52 space-y-2 overflow-y-auto">
            {chat.map((line) => (
              <div
                key={line.id}
                className={cn(
                  "max-w-[95%] rounded-xl border px-3 py-2 text-xs leading-5",
                  line.role === "user"
                    ? "ml-auto border-border/60 bg-background"
                    : "border-border/40 bg-muted/60",
                )}
              >
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  {line.role === "user" ? "вы" : "генератор"}
                </p>
                <p className="mt-0.5 whitespace-pre-wrap break-words">{line.text}</p>
              </div>
            ))}
          </div>
        ) : null}

        <form onSubmit={generateWithAgent} className="mt-3 flex flex-col gap-2">
          <textarea
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            rows={2}
            maxLength={600}
            placeholder="Например: задание на пересчёт корзины со скидкой, ошибка в стартовом коде"
            aria-label="Описание задания для агента"
            className={FIELD}
            disabled={generating}
          />
          <div className="flex flex-wrap items-center gap-2">
            {TASK_DIFFICULTIES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setDifficulty(item.id)}
                aria-pressed={difficulty === item.id}
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-xs transition-colors",
                  difficulty === item.id
                    ? "border-foreground/40 bg-muted font-medium"
                    : "border-border/60 text-muted-foreground hover:bg-muted/50",
                )}
              >
                {item.label}
              </button>
            ))}
            <Button
              type="submit"
              size="sm"
              className="ml-auto"
              disabled={generating || prompt.trim().length < 5}
            >
              {generating ? "Генерирую…" : "Сгенерировать"}
            </Button>
          </div>
          {agentError ? <p className="text-xs text-destructive">{agentError}</p> : null}
        </form>
      </section>

      <form onSubmit={save} className="flex flex-col gap-4 rounded-2xl border border-border/60 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium">Класс</span>
            <SelectMenu
              label="Класс"
              value={targetClass}
              options={classes.map((item) => ({
                value: item.id,
                label: item.name,
                description: `участников: ${item.members}`,
              }))}
              onChange={setTargetClass}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium">Стек</span>
            <SelectMenu
              label="Стек задания"
              value={stack}
              options={ASSIGNMENT_STACKS.map((item) => ({
                value: item.id,
                label: item.label,
              }))}
              onChange={(value) => setStack(value as AssignmentStack)}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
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
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="assignment-description" className="text-xs font-medium">
            Что проверить
          </label>
          <textarea
            id="assignment-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={2}
            maxLength={600}
            className={FIELD}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="assignment-files" className="text-xs font-medium">
            Стартовый код
          </label>
          <p className="text-[11px] leading-4 text-muted-foreground">
            Несколько файлов: каждый начинается с <code>=== путь/файла</code>.
          </p>
          <textarea
            id="assignment-files"
            value={starterDraft}
            onChange={(event) => setStarterDraft(event.target.value)}
            rows={9}
            placeholder={STARTER_PLACEHOLDER}
            required
            className={`${FIELD} font-mono text-xs leading-5`}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="assignment-tests" className="text-xs font-medium">
            Скрытые тесты — по одному в строке
          </label>
          <textarea
            id="assignment-tests"
            value={hiddenDraft}
            onChange={(event) => setHiddenDraft(event.target.value)}
            rows={4}
            placeholder="expect(total([1, 2])).toBe(3)"
            required
            className={`${FIELD} font-mono text-xs leading-5`}
          />
        </div>

        <div className="flex flex-col gap-2 text-xs">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={allowCreateFiles}
              onChange={(event) => setAllowCreateFiles(event.target.checked)}
            />
            Разрешить агенту создавать новые файлы
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={allowMultipleSubmissions}
              onChange={(event) => setAllowMultipleSubmissions(event.target.checked)}
            />
            Разрешить несколько сдач (иначе принятая работа блокирует повторную)
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] leading-5 text-muted-foreground">
            Тесты исполняются на сервере при сдаче и студенту не показываются.
          </p>
          <Button
            type="submit"
            size="sm"
            disabled={
              saving ||
              targetClass.length === 0 ||
              title.trim().length < 3 ||
              starterDraft.trim().length === 0 ||
              hiddenDraft.trim().length === 0
            }
          >
            {saving ? "Сохраняю…" : "Создать задание"}
          </Button>
        </div>
      </form>
    </div>
  );
}
