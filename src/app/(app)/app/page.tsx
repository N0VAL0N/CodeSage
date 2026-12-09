import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { tasks } from "@/content/tasks";
import { cn } from "@/lib/utils";

const loop = [
  {
    title: "Выбери задачу",
    description: "Дефект из реального кода: с симптомом, файлом и тестами, которые уже падают.",
  },
  {
    title: "Спроси наставника",
    description: "Ответ приходит вопросом. Уровень строгости меняется в один клик.",
  },
  {
    title: "Проверь тестом",
    description: "Правка в песочнице, прогон тестов, следующая итерация до зелёного.",
  },
];

export default function AppHomePage() {
  const nextTask = tasks[0];

  return (
    <div className="mx-auto w-full max-w-5xl">
      <p className="text-sm text-muted-foreground">Workspace</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Рабочее место</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Один дефект за раз: разбор, подсказки наставника и тест, который подтверждает, что стало
        лучше.
      </p>

      <div className="mt-10 grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-border/60 p-5">
          <p className="text-sm text-muted-foreground">Задач в каталоге</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight">{tasks.length}</p>
        </div>
        <div className="rounded-2xl border border-border/60 p-5">
          <p className="text-sm text-muted-foreground">Уровень</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight">1</p>
        </div>
        <div className="rounded-2xl border border-border/60 p-5">
          <p className="text-sm text-muted-foreground">XP</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight">0</p>
        </div>
      </div>

      <section className="mt-4 rounded-3xl border border-border/60 bg-muted/30 p-8">
        <p className="text-sm font-medium text-muted-foreground">Следующий шаг</p>
        <h2 className="mt-3 text-2xl font-semibold tracking-tight">{nextTask.title}</h2>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{nextTask.summary}</p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Link
            href={`/tasks/${nextTask.id}`}
            className={cn(buttonVariants({ size: "lg" }), "h-11 px-6")}
          >
            Открыть задачу
          </Link>
          <Link
            href="/tasks"
            className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 px-6")}
          >
            Все задачи
          </Link>
        </div>
      </section>

      <section className="mt-4 rounded-2xl border border-border/60 p-5 sm:flex sm:items-center sm:justify-between sm:gap-6">
        <div>
          <p className="text-sm font-medium">Свой проект</p>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
            Загрузи папку с кодом: скелет собирается локально, секреты маскируются, наставник
            разбирает уже твою архитектуру.
          </p>
        </div>
        <Link
          href="/project"
          className={cn(buttonVariants({ variant: "outline", size: "lg" }), "mt-4 h-11 shrink-0 px-6 sm:mt-0")}
        >
          Загрузить проект
        </Link>
      </section>

      <section className="mt-12">
        <h2 className="text-lg font-medium">Как идёт разбор</h2>
        <ol className="mt-6 grid gap-6 sm:grid-cols-3">
          {loop.map((step, index) => (
            <li key={step.title} className="border-t border-border/60 pt-4">
              <p className="font-mono text-xs text-muted-foreground">
                {String(index + 1).padStart(2, "0")}
              </p>
              <h3 className="mt-2 font-medium">{step.title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{step.description}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

