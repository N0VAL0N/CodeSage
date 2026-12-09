import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { categoryLabels, getTask, severityLabels, tasks } from "@/content/tasks";
import { cn } from "@/lib/utils";

type TaskPageProps = {
  params: Promise<{ id: string }>;
};

export function generateStaticParams() {
  return tasks.map((task) => ({ id: task.id }));
}

export async function generateMetadata({ params }: TaskPageProps): Promise<Metadata> {
  const { id } = await params;
  const task = getTask(id);

  return {
    title: task ? task.title : "Задача",
    description: task?.summary,
  };
}

export default async function TaskPage({ params }: TaskPageProps) {
  const { id } = await params;
  const task = getTask(id);

  if (!task) {
    notFound();
  }

  const entry = task.files.find((file) => file.path === task.entryFile) ?? task.files[0];

  return (
    <div className="mx-auto w-full max-w-4xl">
      <Link
        href="/tasks"
        className="text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        ← Все задачи
      </Link>

      <div className="mt-6 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full border border-border px-2 py-0.5">
          {severityLabels[task.severity]}
        </span>
        <span className="text-muted-foreground">{categoryLabels[task.category]}</span>
        <span className="text-muted-foreground">· {task.minutes} мин</span>
      </div>

      <h1 className="mt-4 text-3xl font-semibold tracking-tight text-balance">{task.title}</h1>
      <p className="mt-3 max-w-2xl leading-7 text-muted-foreground">{task.summary}</p>

      <div className="mt-8 rounded-2xl border border-border/60 bg-muted/30 p-6">
        <p className="text-sm font-medium">Симптом</p>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{task.symptom}</p>
      </div>

      <section className="mt-10">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-lg font-medium">Код</h2>
          <p className="font-mono text-xs text-muted-foreground">{entry.path}</p>
        </div>
        <pre className="mt-4 overflow-x-auto rounded-2xl border border-border/60 bg-background p-5 font-mono text-xs leading-6">
          <code>{entry.content}</code>
        </pre>
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-medium">Подсказки</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Открывай по одной — наставник в сессии ведёт теми же вопросами.
        </p>
        <div className="mt-4 divide-y divide-border/60 border-y border-border/60">
          {task.hints.map((hint, index) => (
            <details key={hint} className="group py-4">
              <summary className="flex cursor-pointer list-none items-center gap-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
                <span className="font-mono text-xs text-muted-foreground">
                  {String(index + 1).padStart(2, "0")}
                </span>
                Подсказка
                <span
                  aria-hidden
                  className="ml-auto text-muted-foreground transition-transform group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <p className="mt-3 pl-8 text-sm leading-6 text-muted-foreground">{hint}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="mt-10 rounded-2xl border border-border/60 p-6">
        <p className="text-sm font-medium">Проверки</p>
        <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
          {task.cases.map((testCase) => (
            <li key={testCase.name} className="flex gap-3">
              <span aria-hidden className="text-foreground">
                ·
              </span>
              {testCase.name}
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-10 flex flex-col gap-3 pb-4 sm:flex-row">
        <Link
          href={`/tasks/${task.id}/solve`}
          className={cn(buttonVariants({ size: "lg" }), "h-11 px-6")}
        >
          Открыть песочницу
        </Link>
        <Link
          href="/tasks"
          className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 px-6")}
        >
          Выбрать другую задачу
        </Link>
      </div>
    </div>
  );
}
