"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { budgetPlanFromDb, planLabel } from "@/lib/billing/plan";
import { fetchMe, invalidateMe, setCachedMe, type MeResponse } from "@/lib/client/auth";
import { DEFAULT_BUDGET_LIMITS, compactTokens } from "@/lib/core/agent/budget";

/**
 * Кто вошёл — в подвале сайдбара.
 *
 * Состояние спрашиваем у `/api/auth/me`, а не у серверного layout: layout
 * статический, а сессия — request-time данные. Запрос общий с профилем и
 * главной (`src/lib/client/auth.ts`), поэтому одна страница не делает
 * несколько одинаковых обращений к `sessions`.
 */

export function AuthStatus() {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [pending, setPending] = useState(false);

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

  async function handleLogout() {
    setPending(true);

    try {
      await fetch("/api/auth/logout", { method: "POST" });
      invalidateMe();
      setCachedMe({ user: null, dbReady: me?.dbReady ?? false });
      setMe({ user: null, dbReady: me?.dbReady ?? false });
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  if (!me) {
    return <p className="text-xs text-muted-foreground">Проверяем вход…</p>;
  }

  if (!me.user) {
    return (
      <div className="text-xs text-muted-foreground">
        <p className="text-foreground">Гостевой режим</p>
        <p className="mt-1">
          {compactTokens(DEFAULT_BUDGET_LIMITS.free)} токенов в неделю на устройство
        </p>
        <div className="mt-3 flex gap-3">
          <Link href="/login" className="text-foreground underline underline-offset-4">
            Войти
          </Link>
          <Link href="/register" className="text-foreground underline underline-offset-4">
            Регистрация
          </Link>
        </div>
      </div>
    );
  }

  const plan = budgetPlanFromDb(me.user.plan);

  return (
    <div className="text-xs text-muted-foreground">
      <p className="truncate text-foreground" title={me.user.email}>
        {me.user.email}
      </p>
      <p className="mt-1">
        {planLabel(plan)}
        {plan === "unlimited"
          ? ""
          : ` · ${compactTokens(DEFAULT_BUDGET_LIMITS[plan])} токенов в неделю`}
      </p>
      <button
        type="button"
        onClick={handleLogout}
        disabled={pending}
        className="mt-3 underline underline-offset-4 hover:text-foreground disabled:opacity-50"
      >
        {pending ? "Выходим…" : "Выйти"}
      </button>
    </div>
  );
}
