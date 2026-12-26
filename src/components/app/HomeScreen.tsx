"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Flame, Sparkles } from "lucide-react";

import { ProjectsPanel } from "@/components/app/ProjectsPanel";
import { ClassesPanel } from "@/components/classes/ClassesPanel";
import { buttonVariants } from "@/components/ui/button";
import { budgetPlanFromDb, planLabel as billingPlanLabel } from "@/lib/billing/plan";
import { fetchMe, type MeResponse } from "@/lib/client/auth";
import {
  getLearningSnapshot,
  getServerLearningSnapshot,
  hydrateLearningProgress,
  subscribeLearning,
} from "@/lib/client/progress";
import { DEFAULT_BUDGET_LIMITS, compactTokens } from "@/lib/core/agent/budget";
import { levelFromXp, routeProgress, xpIntoLevel, XP_PER_LEVEL } from "@/lib/core/plan/progress";
import { cn } from "@/lib/utils";

/**
 * `/home` — главный экран: кто вошёл, какие проекты уже на устройстве, в каких
 * классах состоит пользователь. Прогресс и квота живут на своих страницах,
 * здесь — только вход в продукт.
 */

function initials(name: string): string {
  const clean = name.trim();
  if (!clean) return "?";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function planBadgeClass(plan: string): string {
  if (plan === "Безлимит") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
  if (plan === "Тестировщик") return "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400";
  if (plan === "Pro") return "border-primary/30 bg-primary/10 text-primary";
  if (plan === "Team") return "border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400";
  if (plan === "Standard") return "border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400";
  return "border-border/60 bg-muted text-muted-foreground";
}

export function HomeScreen() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const progress = useSyncExternalStore(
    subscribeLearning,
    getLearningSnapshot,
    getServerLearningSnapshot,
  );

  useEffect(() => {
    hydrateLearningProgress();
  }, []);

  useEffect(() => {
    let cancelled = false;

    fetchMe()
      .then((data) => {
        if (!cancelled) setMe(data);
      })
      .catch(() => {
        if (!cancelled) setMe({ user: null, dbReady: false });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const greeting = me?.user?.name?.trim() || me?.user?.email;
  const displayName = greeting || "Гость";
  const plan = me?.user ? budgetPlanFromDb(me.user.plan) : "free";
  const planName = me?.user ? billingPlanLabel(plan) : "Гость";
  const weeklyTokens =
    plan === "unlimited" ? "безлимит" : compactTokens(DEFAULT_BUDGET_LIMITS[plan]);
  const level = levelFromXp(progress.xp);
  const intoLevel = xpIntoLevel(progress.xp);
  const route = routeProgress(progress);
  const xpPercent = Math.min(100, Math.round((intoLevel / XP_PER_LEVEL) * 100));

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Главная</h1>
        {me === null ? (
          <p className="text-sm text-muted-foreground">Проверяем вход…</p>
        ) : me.user ? (
          <p className="text-sm text-muted-foreground">
            Вы вошли как <span className="text-foreground">{greeting}</span>. Тариф: {planName} ·{" "}
            {weeklyTokens} токенов в неделю.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Гостевой режим: агент, наставник и песочница работают, но классы и прогресс в БД не
            сохраняются.
          </p>
        )}
      </header>

      {me && !me.user ? (
        <div className="rounded-xl border border-border/60 p-4">
          <p className="text-sm text-muted-foreground">
            Аккаунт нужен для классов, активации ключа вуза и прогресса в БД. Квота {weeklyTokens}{" "}
            токенов в неделю есть и без него — она считается на устройство.
          </p>
          <div className="mt-3 flex gap-3">
            <Link href="/register" className={cn(buttonVariants({ size: "sm" }))}>
              Создать аккаунт
            </Link>
            <Link href="/login" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
              Войти
            </Link>
          </div>
        </div>
      ) : null}

      <section className="flex flex-col gap-3">
        <ProjectsPanel limit={4} layout="grid" />
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/project/new"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "inline-flex")}
          >
            Загрузить проект
          </Link>
          <Link
            href="/app"
            className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Маршрут обучения
          </Link>
          <Link
            href="/tasks"
            className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Каталог задач
          </Link>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-medium">Классы</h2>
          <Link
            href="/classes"
            className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Все классы
          </Link>
        </div>
        <ClassesPanel />
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-medium">Аккаунт</h2>
          <Link
            href="/profile"
            className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Профиль и тариф
          </Link>
        </div>
        <div className="rounded-2xl border border-border/60 p-5">
          <div className="flex flex-wrap items-start gap-4">
            <div
              aria-hidden="true"
              className="flex size-14 shrink-0 items-center justify-center rounded-2xl border border-border/60 bg-muted text-lg font-semibold tracking-tight"
            >
              {initials(displayName)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-lg font-semibold tracking-tight">{displayName}</p>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                    planBadgeClass(plan),
                  )}
                >
                  <Sparkles className="size-3" aria-hidden="true" />
                  {planName}
                </span>
              </div>
              <p className="mt-0.5 truncate text-sm text-muted-foreground">
                {me?.user
                  ? me.user.name?.trim()
                    ? me.user.email
                    : `Тариф: ${planName} · ${weeklyTokens} токенов в неделю`
                  : "Гостевой режим: прогресс хранится на устройстве"}
              </p>
            </div>
            {me?.user ? (
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/profile"
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-8 px-3")}
                >
                  Профиль
                </Link>
                <Link
                  href="/settings"
                  className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-8 px-3")}
                >
                  Настройки
                </Link>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Link href="/register" className={cn(buttonVariants({ size: "sm" }), "h-8 px-3")}>
                  Создать аккаунт
                </Link>
                <Link
                  href="/settings"
                  className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-8 px-3")}
                >
                  Настройки
                </Link>
              </div>
            )}
          </div>

          <div className="mt-5 border-t border-border/60 pt-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="font-medium">Уровень {level}</span>
              <span className="text-muted-foreground">{progress.xp} XP</span>
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <Flame className="size-3.5 text-orange-500" aria-hidden="true" />
                Стрик {progress.streakDays} дн.
              </span>
              <span className="text-muted-foreground">
                {route.doneSteps}/{route.totalSteps} шагов маршрута
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300"
                style={{ width: `${xpPercent}%` }}
              />
            </div>
            <p className="mt-1.5 font-mono text-[10px] text-muted-foreground">
              {intoLevel} / {XP_PER_LEVEL} XP до следующего уровня
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

