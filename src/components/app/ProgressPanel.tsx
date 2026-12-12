"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";

import { buttonVariants } from "@/components/ui/button";
import {
  getLearningSnapshot,
  getServerLearningSnapshot,
  hydrateLearningProgress,
  subscribeLearning,
} from "@/lib/client/progress";
import {
  levelFromXp,
  nextCurriculumStep,
  routeProgress,
  xpIntoLevel,
  XP_PER_LEVEL,
  xpToNextLevel,
} from "@/lib/core/plan/progress";
import { cn } from "@/lib/utils";

/**
 * Прогресс ученика на дашборде. Данные из localStorage, поэтому сервер
 * отдаёт пустой снимок (level 1, 0 XP) и клиент дорисовывает поверх —
 * разметка при гидрации совпадает.
 */
export function ProgressPanel() {
  const progress = useSyncExternalStore(
    subscribeLearning,
    getLearningSnapshot,
    getServerLearningSnapshot,
  );

  // После входа прогресс подтягивается из БД один раз на загрузку страницы.
  useEffect(() => {
    hydrateLearningProgress();
  }, []);

  const level = levelFromXp(progress.xp);
  const intoLevel = xpIntoLevel(progress.xp);
  const toNext = xpToNextLevel(progress.xp);
  const route = routeProgress(progress);
  const next = nextCurriculumStep(progress);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-border/60 p-5">
          <p className="text-sm text-muted-foreground">Уровень</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight">{level}</p>
          <p className="mt-2 font-mono text-[11px] text-muted-foreground">
            {intoLevel} / {XP_PER_LEVEL} XP в уровне
          </p>
        </div>
        <div className="rounded-2xl border border-border/60 p-5">
          <p className="text-sm text-muted-foreground">XP</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight">{progress.xp}</p>
          <p className="mt-2 font-mono text-[11px] text-muted-foreground">
            до следующего — {toNext}
          </p>
        </div>
        <div className="rounded-2xl border border-border/60 p-5">
          <p className="text-sm text-muted-foreground">Стрик</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight">
            {progress.streakDays} <span className="text-base font-normal text-muted-foreground">дн.</span>
          </p>
          <p className="mt-2 font-mono text-[11px] text-muted-foreground">
            {route.doneSteps} / {route.totalSteps} шагов маршрута
          </p>
        </div>
      </div>

      <section className="rounded-3xl border border-border/60 bg-muted/30 p-8">
        <p className="text-sm font-medium text-muted-foreground">
          {next ? `Следующий шаг · юнит ${next.unit.level}` : "Маршрут пройден"}
        </p>
        <h2 className="mt-3 text-2xl font-semibold tracking-tight">
          {next ? next.step.title : "Все шаги закрыты"}
        </h2>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
          {next
            ? `${next.unit.title}: ${next.step.instruction}`
            : "Дальше — свой проект: загрузи папку и разбери уже свою архитектуру."}
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/project"
            className={cn(buttonVariants({ size: "lg" }), "h-11 px-6")}
          >
            {next ? "Начать шаг в воркспейсе" : "Загрузить свой проект"}
          </Link>
          <Link
            href="/tasks"
            className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 px-6")}
          >
            Каталог задач
          </Link>
        </div>
      </section>
    </div>
  );
}
