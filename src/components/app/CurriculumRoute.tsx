"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";

import { buttonVariants } from "@/components/ui/button";
import {
  stepKey,
  type CurriculumCheck,
  type CurriculumStepType,
  type CurriculumUnit,
} from "@/content/curriculum";
import {
  getLearningSnapshot,
  getServerLearningSnapshot,
  hydrateLearningProgress,
  recordCompletedStep,
  subscribeLearning,
} from "@/lib/client/progress";
import { nextCurriculumStep } from "@/lib/core/plan/progress";
import { cn } from "@/lib/utils";

const typeLabels: Record<CurriculumStepType, string> = {
  read: "чтение",
  debug: "отладка",
  refactor: "рефакторинг",
};

const checkLabels: Record<CurriculumCheck, string> = {
  manual: "отметить вручную",
  tests: "проверка тестами",
  preview: "проверка в предпросмотре",
};

interface CurriculumRouteProps {
  /** Юниты маршрута из контента: сервер отдаёт их как данные, прогресс — клиент. */
  units: CurriculumUnit[];
  trackId: string;
}

/**
 * Маршрут с прогрессом: юниты, шаги и статус каждого шага.
 *
 * Шаги с проверкой `manual` (чтение) закрываются кнопкой — XP и стрик пишутся
 * в тот же стор, что и шаги из воркспейса, поэтому повторное закрытие ничего
 * не начисляет (`registerStep` дедуплицирует по ключу). Шаги с тестами и
 * предпросмотром уводят в воркспейс: там их закрывает план сессии.
 */
export function CurriculumRoute({ units, trackId }: CurriculumRouteProps) {
  const progress = useSyncExternalStore(
    subscribeLearning,
    getLearningSnapshot,
    getServerLearningSnapshot,
  );

  useEffect(() => {
    hydrateLearningProgress();
  }, []);

  const next = nextCurriculumStep(progress, trackId);
  const nextKey = next ? stepKey(next.unit.id, next.step.id) : null;

  const totalSteps = units.reduce((sum, unit) => sum + unit.steps.length, 0);
  const totalXp = units.reduce(
    (sum, unit) => sum + unit.steps.reduce((unitSum, step) => unitSum + step.xp, 0),
    0,
  );
  let doneSteps = 0;
  let doneXp = 0;

  for (const unit of units) {
    for (const step of unit.steps) {
      if (progress.completedKeys.includes(stepKey(unit.id, step.id))) {
        doneSteps += 1;
        doneXp += step.xp;
      }
    }
  }

  const share = totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 100) : 0;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border/60 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm font-medium">
            Пройдено {doneSteps} из {totalSteps} шагов
          </p>
          <p className="font-mono text-[11px] text-muted-foreground">
            {doneXp} / {totalXp} XP маршрута · {share}%
          </p>
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={totalSteps}
          aria-valuenow={doneSteps}
          aria-label="Прогресс маршрута"
          className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-foreground transition-[width] duration-300"
            style={{ width: `${share}%` }}
          />
        </div>
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          {next
            ? `Следующий шаг — «${next.step.title}» в юните ${next.unit.level}: ${next.unit.title}.`
            : "Все шаги маршрута закрыты. Дальше — свой проект и задачи из каталога."}
        </p>
      </div>

      <ol className="space-y-4">
        {units.map((unit, index) => {
          const steps = [...unit.steps].sort((a, b) => a.seq - b.seq);
          const closed = steps.filter((step) =>
            progress.completedKeys.includes(stepKey(unit.id, step.id)),
          ).length;
          const unitDone = closed === steps.length;
          const active = next?.unit.id === unit.id;
          const unitShare = steps.length > 0 ? Math.round((closed / steps.length) * 100) : 0;

          return (
            <li
              key={unit.id}
              className={cn(
                "rounded-2xl border p-5",
                unitDone
                  ? "border-border/40 bg-muted/20"
                  : active
                    ? "border-foreground/30"
                    : "border-border/60",
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-[11px] text-muted-foreground">
                    юнит {unit.level} · {index + 1} из {units.length}
                  </p>
                  <h3 className="mt-1 font-medium">{unit.title}</h3>
                  <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
                    {unit.summary}
                  </p>
                </div>
                <div className="min-w-36 shrink-0">
                  <p className="flex items-baseline justify-between gap-2 font-mono text-[11px] text-muted-foreground">
                    <span>
                      {closed} / {steps.length} шагов
                    </span>
                    <span>{unitShare}%</span>
                  </p>
                  <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-foreground/70 transition-[width] duration-300"
                      style={{ width: `${unitShare}%` }}
                    />
                  </div>
                  {unitDone ? (
                    <p className="mt-2 text-right font-mono text-[10px] text-muted-foreground">
                      юнит закрыт
                    </p>
                  ) : active ? (
                    <p className="mt-2 text-right font-mono text-[10px] text-muted-foreground">
                      сейчас здесь
                    </p>
                  ) : null}
                </div>
              </div>

              <ul className="mt-4 space-y-2">
                {steps.map((step) => {
                  const key = stepKey(unit.id, step.id);
                  const done = progress.completedKeys.includes(key);
                  const isNext = key === nextKey;

                  return (
                    <li
                      key={step.id}
                      className={cn(
                        "gap-4 rounded-xl border p-3 sm:flex sm:items-center",
                        done
                          ? "border-border/40 bg-background/40"
                          : isNext
                            ? "border-foreground/30 bg-muted/40"
                            : "border-border/60",
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "grid size-6 shrink-0 place-items-center rounded-full border font-mono text-[11px]",
                          done
                            ? "border-foreground/40 bg-foreground text-background"
                            : isNext
                              ? "border-foreground/40 text-foreground"
                              : "border-border text-muted-foreground",
                        )}
                      >
                        {done ? <Check className="size-3.5" /> : step.seq}
                      </span>

                      <div className="min-w-0 flex-1">
                        <p className={cn("text-sm font-medium", done && "text-muted-foreground")}>
                          {step.title}
                          {isNext ? (
                            <span className="ml-2 align-middle font-mono text-[10px] font-normal text-muted-foreground">
                              следующий шаг
                            </span>
                          ) : null}
                        </p>
                        <p className="mt-1 text-xs leading-5 text-muted-foreground">
                          {step.instruction}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                          {typeLabels[step.type]} · {checkLabels[step.check]} · {step.xp} XP
                        </p>
                      </div>

                      <div className="mt-2 shrink-0 sm:mt-0">
                        {done ? (
                          <span className="font-mono text-[11px] text-muted-foreground">
                            закрыт
                          </span>
                        ) : step.check === "manual" ? (
                          <button
                            type="button"
                            onClick={() => recordCompletedStep({ key, xp: step.xp })}
                            className={cn(
                              buttonVariants({
                                variant: isNext ? "default" : "outline",
                                size: "sm",
                              }),
                              "h-8 px-3 text-xs",
                            )}
                          >
                            Отметить прочитанным
                          </button>
                        ) : (
                          <Link
                            href="/project"
                            className={cn(
                              buttonVariants({
                                variant: isNext ? "default" : "outline",
                                size: "sm",
                              }),
                              "h-8 px-3 text-xs",
                            )}
                          >
                            {isNext ? "Открыть в воркспейсе" : "В воркспейс"}
                          </Link>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

