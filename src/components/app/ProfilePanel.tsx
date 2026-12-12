"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  getLearningSnapshot,
  getServerLearningSnapshot,
  hydrateLearningProgress,
  subscribeLearning,
} from "@/lib/client/progress";
import {
  levelFromXp,
  routeProgress,
  xpIntoLevel,
  XP_PER_LEVEL,
  xpToNextLevel,
} from "@/lib/core/plan/progress";
import { cn } from "@/lib/utils";

interface MeResponse {
  user: { email: string; name: string | null; plan: string } | null;
  dbReady: boolean;
}

interface ActivationResponse {
  plan?: string;
  validUntil?: string;
  seatsLeft?: number;
  error?: string;
}

const FIELD =
  "w-full rounded-lg border border-border/60 bg-background px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50";

const CARD = "rounded-2xl border border-border/60 p-5";

/**
 * Профиль: аккаунт, тариф, прогресс и активация ключа вуза.
 *
 * Сессия читается с `/api/auth/me` (layout статический), прогресс — из
 * клиентского стора: гостю он живёт в localStorage, после входа тот же стор
 * синхронизируется с БД.
 */
export function ProfilePanel() {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const progress = useSyncExternalStore(
    subscribeLearning,
    getLearningSnapshot,
    getServerLearningSnapshot,
  );

  useEffect(() => {
    let cancelled = false;

    // Прогресс в профиле — тот же стор, что на дашборде: после входа подтягиваем БД.
    hydrateLearningProgress();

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

  const level = levelFromXp(progress.xp);
  const route = routeProgress(progress);
  const plan = me?.user?.plan === "pro" ? "Pro" : "Free";

  async function handleActivate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (code.trim().length === 0) return;

    setBusy(true);
    setNotice(null);
    setError(null);

    try {
      const response = await fetch("/api/billing/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = (await response.json()) as ActivationResponse;

      if (!response.ok) {
        setError(data.error ?? "Не удалось активировать ключ.");
        return;
      }

      setCode("");
      setNotice(
        `Ключ активирован: тариф ${data.plan ?? "student"}` +
          (data.validUntil ? ` до ${new Date(data.validUntil).toLocaleDateString("ru-RU")}` : "") +
          (typeof data.seatsLeft === "number" ? `. Мест осталось: ${data.seatsLeft}.` : "."),
      );

      // Тариф в шапке и квоте берётся из БД — перечитываем «кто я».
      const refreshed = await fetch("/api/auth/me", { cache: "no-store" });
      if (refreshed.ok) setMe((await refreshed.json()) as MeResponse);
      router.refresh();
    } catch {
      setError("Сеть недоступна: проверьте соединение.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);

    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setMe({ user: null, dbReady: me?.dbReady ?? false });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (me === null) {
    return <p className="text-sm text-muted-foreground">Проверяем вход…</p>;
  }

  return (
    <div className="flex flex-col gap-6">
      {error ? (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {notice ? (
        <p role="status" className="rounded-xl border border-border/60 bg-muted px-3 py-2 text-sm">
          {notice}
        </p>
      ) : null}

      <section className={CARD}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">Аккаунт</p>
            <p className="mt-1 truncate text-lg font-medium">
              {me.user ? me.user.name?.trim() || me.user.email : "Гостевой режим"}
            </p>
            {me.user && me.user.name ? (
              <p className="mt-0.5 truncate text-sm text-muted-foreground">{me.user.email}</p>
            ) : null}
          </div>

          <div className="flex flex-col items-end gap-2">
            <span className="rounded-full border border-border/60 px-3 py-1 text-xs">
              Тариф: {me.user ? plan : "гость"}
            </span>
            {me.user ? (
              <Button size="sm" variant="outline" onClick={handleLogout} disabled={busy}>
                {busy ? "Выходим…" : "Выйти"}
              </Button>
            ) : (
              <div className="flex gap-2">
                <Link href="/login" className={cn(buttonVariants({ size: "sm" }))}>
                  Войти
                </Link>
                <Link
                  href="/register"
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                >
                  Регистрация
                </Link>
              </div>
            )}
          </div>
        </div>

        {!me.dbReady ? (
          <p className="mt-3 rounded-lg border border-border/60 bg-muted px-3 py-2 text-xs leading-5 text-muted-foreground">
            База данных не настроена: вход, классы и синхронизация прогресса недоступны, остальной
            продукт работает.
          </p>
        ) : null}
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className={CARD}>
          <p className="text-sm text-muted-foreground">Уровень</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight">{level}</p>
          <p className="mt-2 font-mono text-[11px] text-muted-foreground">
            {xpIntoLevel(progress.xp)} / {XP_PER_LEVEL} XP в уровне
          </p>
        </div>
        <div className={CARD}>
          <p className="text-sm text-muted-foreground">XP</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight">{progress.xp}</p>
          <p className="mt-2 font-mono text-[11px] text-muted-foreground">
            до следующего — {xpToNextLevel(progress.xp)}
          </p>
        </div>
        <div className={CARD}>
          <p className="text-sm text-muted-foreground">Стрик</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight">
            {progress.streakDays}{" "}
            <span className="text-base font-normal text-muted-foreground">дн.</span>
          </p>
          <p className="mt-2 font-mono text-[11px] text-muted-foreground">
            {route.doneSteps} / {route.totalSteps} шагов маршрута
          </p>
        </div>
      </section>

      <section className={CARD}>
        <p className="text-sm font-medium">Ключ вуза или школы</p>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          Активация привязывает ключ к аккаунту и включает Pro. Ключ одноразовый — не передавайте
          его другим.
        </p>

        {me.user ? (
          <form onSubmit={handleActivate} className="mt-4 flex flex-col gap-2 sm:flex-row">
            <label htmlFor="activation-code" className="sr-only">
              Код активации
            </label>
            <input
              id="activation-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="CODESAGE-UNI-8F2A-99X"
              autoComplete="off"
              spellCheck={false}
              className={`${FIELD} font-mono uppercase sm:flex-1`}
            />
            <Button type="submit" disabled={busy || code.trim().length === 0}>
              {busy ? "Активируем…" : "Активировать"}
            </Button>
          </form>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            Активация доступна после входа:{" "}
            <Link href="/login" className="text-foreground underline underline-offset-4">
              войти
            </Link>{" "}
            или{" "}
            <Link href="/register" className="text-foreground underline underline-offset-4">
              создать аккаунт
            </Link>
            .
          </p>
        )}
      </section>

      <section className={CARD}>
        <p className="text-sm font-medium">Дальше</p>
        <div className="mt-3 flex flex-wrap gap-3 text-xs">
          <Link href="/app" className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Маршрут и следующий шаг
          </Link>
          <Link href="/classes" className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Классы
          </Link>
          <Link href="/settings" className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Настройки устройства
          </Link>
          <Link href="/pricing" className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Тарифы
          </Link>
        </div>
      </section>
    </div>
  );
}
