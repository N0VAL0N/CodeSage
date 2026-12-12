"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ProjectsPanel } from "@/components/app/ProjectsPanel";
import { ClassesPanel } from "@/components/classes/ClassesPanel";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * `/home` — главный экран: кто вошёл, какие проекты уже на устройстве, в каких
 * классах состоит пользователь. Прогресс и квота живут на своих страницах,
 * здесь — только вход в продукт.
 */

interface MeResponse {
  user: { email: string; name: string | null; plan: string } | null;
  dbReady: boolean;
}

const DAILY_TOKENS = "100k";

export function HomeScreen() {
  const [me, setMe] = useState<MeResponse | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetch("/api/auth/me", { cache: "no-store" })
      .then((response) => response.json() as Promise<MeResponse>)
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

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Главная</h1>
        {me === null ? (
          <p className="text-sm text-muted-foreground">Проверяем вход…</p>
        ) : me.user ? (
          <p className="text-sm text-muted-foreground">
            Вы вошли как <span className="text-foreground">{greeting}</span>. Тариф:{" "}
            {me.user.plan === "pro" ? "Pro" : "Free"} · {DAILY_TOKENS} токенов в сутки.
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
            Аккаунт нужен для классов, активации ключа вуза и прогресса в БД. Квота {DAILY_TOKENS}{" "}
            токенов в сутки есть и без него — она считается на устройство.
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
        <ProjectsPanel limit={4} />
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
        <h2 className="text-lg font-medium">Аккаунт</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Link
            href="/profile"
            className="rounded-xl border border-border/60 p-4 transition-colors hover:bg-muted"
          >
            <p className="font-medium">Профиль</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Тариф, XP и стрик, активация ключа вуза, выход.
            </p>
          </Link>
          <Link
            href="/settings"
            className="rounded-xl border border-border/60 p-4 transition-colors hover:bg-muted"
          >
            <p className="font-medium">Настройки</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Контур агента, раскладка воркспейса и локальные данные.
            </p>
          </Link>
        </div>
      </section>
    </div>
  );
}

