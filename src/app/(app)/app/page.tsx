import Link from "next/link";

import { ProgressPanel } from "@/components/app/ProgressPanel";
import { buttonVariants } from "@/components/ui/button";
import { getTrack, totalSteps, totalXp, unitsInOrder } from "@/content/curriculum";
import { tasks } from "@/content/tasks";
import { cn } from "@/lib/utils";

const loop = [
  {
    title: "Выбери шаг маршрута",
    description: "Юнит задаёт тему и проверку: разбор, тесты в песочнице или предпросмотр.",
  },
  {
    title: "Спроси наставника",
    description: "Ответ приходит вопросом. Каждая попытка поднимает уровень подсказки, на пятой — решение.",
  },
  {
    title: "Закрой шаг доказательством",
    description: "Тест зелёный — шаг закрыт, XP начислен один раз. Прогресс не сгорает при перезагрузке.",
  },
];

/** Маршрут статичен: он рендерится на сервере, прогресс дорисовывает клиент. */
export default function AppHomePage() {
  const track = getTrack();
  const units = unitsInOrder();

  return (
    <div className="mx-auto w-full max-w-5xl">
      <p className="text-sm text-muted-foreground">Workspace</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Рабочее место</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Маршрут «{track.title}»: один шаг за раз, подсказки наставника по попыткам и тест, который
        подтверждает, что стало лучше.
      </p>

      <div className="mt-10">
        <ProgressPanel />
      </div>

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
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-medium">Маршрут</h2>
          <p className="font-mono text-[11px] text-muted-foreground">
            {units.length} юнитов · {totalSteps()} шагов · {totalXp()} XP · {tasks.length} задач в
            каталоге
          </p>
        </div>
        <ol className="mt-6 space-y-3">
          {units.map((unit) => (
            <li
              key={unit.id}
              className="rounded-2xl border border-border/60 p-5 sm:flex sm:items-start sm:justify-between sm:gap-6"
            >
              <div className="min-w-0">
                <p className="font-mono text-[11px] text-muted-foreground">юнит {unit.level}</p>
                <h3 className="mt-1 font-medium">{unit.title}</h3>
                <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
                  {unit.summary}
                </p>
              </div>
              <p className="mt-3 shrink-0 font-mono text-[11px] text-muted-foreground sm:mt-0">
                {unit.steps.length} шагов ·{" "}
                {unit.steps.reduce((sum, step) => sum + step.xp, 0)} XP
              </p>
            </li>
          ))}
        </ol>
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
