"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ClassesPanel } from "@/components/classes/ClassesPanel";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * `/home` — точка входа в аккаунт: кто вошёл, сколько дано в сутки, в каких
 * классах состоит. Прогресс по задачам пока живёт в localStorage, поэтому
 * цифры здесь честно подписаны, а не выдаются за серверные.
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
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Главная</h1>
        {me === null ? (
          <p className="text-sm text-muted-foreground">Проверяем вход…</p>
        ) : me.user ? (
          <p className="text-sm text-muted-foreground">
            Вы вошли как <span className="text-foreground">{greeting}</span>. Тариф:{" "}
            {me.user.plan === "pro" ? "Pro" : "Free"}.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Гостевой режим: агент, наставник и песочница работают, но прогресс и классы не сохраняются.
          </p>
        )}
      </header>

      {me && !me.user ? (
        <div className="rounded-xl border border-border/60 p-4">
          <p className="text-sm text-muted-foreground">
            Аккаунт нужен для классов, активации ключа вуза и прогресса в БД. Квота {DAILY_TOKENS} токенов
            в сутки есть и без него — она считается на устройство.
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
        <h2 className="text-lg font-medium">Классы</h2>
        <ClassesPanel />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Куда дальше</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Link
            href="/project"
            className="rounded-xl border border-border/60 p-4 transition-colors hover:bg-muted"
          >
            <p className="font-medium">Свой проект</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Импорт папки, скелет, агент и предпросмотр в одной панели.
            </p>
          </Link>
          <Link
            href="/tasks"
            className="rounded-xl border border-border/60 p-4 transition-colors hover:bg-muted"
          >
            <p className="font-medium">Задачи</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Разбор чужого кода: N+1, забытый await, утечка таймера.
            </p>
          </Link>
        </div>
      </section>
    </div>
  );
}
