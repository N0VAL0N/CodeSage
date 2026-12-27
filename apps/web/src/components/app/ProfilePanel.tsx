"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";

import { PlanPanel } from "@/components/app/PlanPanel";
import { Button, buttonVariants } from "@/components/ui/button";
import { budgetPlanFromDb, budgetPlanFromLicense, canGenerateTasks, planLabel } from "@/lib/billing/plan";
import {
  fetchMe,
  invalidateMe,
  setCachedMe,
  type MeResponse,
} from "@/lib/client/auth";
import {
  getLearningSnapshot,
  getServerLearningSnapshot,
  hydrateLearningProgress,
  subscribeLearning,
} from "@/lib/client/progress";
import {
  levelFromXp,
  xpIntoLevel,
  XP_PER_LEVEL,
  xpToNextLevel,
} from "@/lib/core/plan/progress";
import { cn } from "@/lib/utils";

interface ActivationResponse {
  plan?: string;
  validUntil?: string;
  seatsLeft?: number;
  error?: string;
  /** Погашен ключ лицензии: появилось право вести классы. */
  license?: {
    kindName: string;
    seats: number;
    seatsLeft: number;
    validUntil?: string;
  };
  /** Личный ключ из класса: ученик сразу попал в группу. */
  className?: string;
}

interface LicenseResponse {
  licenses?: OwnedLicense[];
  active?: OwnedLicense | null;
  error?: string;
}

/** Лицензия преподавателя в профиле (`GET /api/billing/license`). */
interface OwnedLicense {
  id: string;
  kindName: string;
  seats: number;
  issuedKeys: number;
  seatsLeft: number;
  validUntil: string;
  active: boolean;
}

const FIELD =
  "w-full rounded-lg border border-border/60 bg-background px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50";

const CARD = "rounded-2xl border border-border/60 p-5";

/** Активная лицензия владельца: одна строка, которую видно и после активации ключа. */
async function refreshLicense(): Promise<OwnedLicense | null> {
  try {
    const response = await fetch("/api/billing/license", { cache: "no-store" });
    if (!response.ok) return null;
    const data = (await response.json()) as LicenseResponse;
    return data.active ?? null;
  } catch {
    return null;
  }
}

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

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  /** Активная лицензия владельца: `null` — её нет или ещё не прочитали. */
  const [license, setLicense] = useState<OwnedLicense | null>(null);

  const progress = useSyncExternalStore(
    subscribeLearning,
    getLearningSnapshot,
    getServerLearningSnapshot,
  );

  useEffect(() => {
    let cancelled = false;

    // Прогресс в профиле — тот же стор, что на дашборде: после входа подтягиваем БД.
    hydrateLearningProgress();

    fetchMe()
      .then((data) => {
        if (cancelled) return;
        setMe(data);
        if (data.user) {
          setName(data.user.name ?? "");
          setEmail(data.user.email);
        }
      })
      .catch(() => {
        if (!cancelled) setMe({ user: null, dbReady: false });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Лицензия нужна только профилю: отдельный запрос, а не поле в `/api/auth/me`.
  // Зависимость — id пользователя: после входа лицензия подтягивается сама.
  const userId = me?.user?.id ?? null;
  useEffect(() => {
    if (!userId) return;

    let cancelled = false;
    void refreshLicense().then((active) => {
      if (!cancelled) setLicense(active);
    });

    return () => {
      cancelled = true;
    };
  }, [userId]);

  const level = levelFromXp(progress.xp);
  const solvedTasks = progress.completedKeys.filter((key) => key.startsWith("task:")).length;
  const rawPlan = me?.user?.plan;
  const plan = rawPlan ? planLabel(budgetPlanFromDb(rawPlan)) : "Free";
  const hasTaskGeneration = rawPlan ? canGenerateTasks(budgetPlanFromDb(rawPlan)) : false;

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

      if (data.license) {
        setNotice(
          `Лицензия «${data.license.kindName}» активирована: ${data.license.seats} мест` +
            (data.license.validUntil
              ? ` до ${new Date(data.license.validUntil).toLocaleDateString("ru-RU")}`
              : "") +
            ". Право создавать классы появилось — откройте раздел «Классы».",
        );
      } else {
        setNotice(
          `Ключ активирован: тариф ${data.plan ? planLabel(budgetPlanFromLicense(data.plan)) : "Standard"}` +
            (data.validUntil ? ` до ${new Date(data.validUntil).toLocaleDateString("ru-RU")}` : "") +
            (typeof data.seatsLeft === "number" ? `. Мест осталось: ${data.seatsLeft}.` : ".") +
            (data.className ? ` Вы добавлены в класс «${data.className}».` : ""),
        );
      }

      // Тариф в шапке и квоте берётся из БД — перечитываем «кто я» и лимит задач.
      invalidateMe();
      setMe(await fetchMe({ force: true }));
      setLicense(await refreshLicense());
      router.refresh();
    } catch {
      setError("Сеть недоступна: проверьте соединение.");
    } finally {
      setBusy(false);
    }
  }

  async function handleProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!me?.user) return;

    setProfileBusy(true);
    setNotice(null);
    setError(null);

    try {
      const response = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, currentPassword, newPassword }),
      });
      const data = (await response.json()) as MeResponse & { error?: string };

      if (!response.ok || !data.user) {
        setError(data.error ?? "Не удалось сохранить профиль.");
        return;
      }

      setMe(data);
      setCachedMe(data);
      setName(data.user.name ?? "");
      setEmail(data.user.email);
      setCurrentPassword("");
      setNewPassword("");
      setNotice("Данные профиля сохранены.");
      router.refresh();
    } catch {
      setError("Сеть недоступна: проверьте соединение.");
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);

    try {
      await fetch("/api/auth/logout", { method: "POST" });
      invalidateMe();
      setCachedMe({ user: null, dbReady: me?.dbReady ?? false, taskQuota: null });
      setMe({ user: null, dbReady: me?.dbReady ?? false, taskQuota: null });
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

      {me.user ? (
        <section className={CARD}>
          <p className="text-sm font-medium">Данные аккаунта</p>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Почта и пароль меняются только с текущим паролем. Имя можно изменить свободно.
          </p>

          <form onSubmit={handleProfile} className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="profile-name" className="text-xs font-medium">
                Имя
              </label>
              <input
                id="profile-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={80}
                className={FIELD}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="profile-email" className="text-xs font-medium">
                Почта
              </label>
              <input
                id="profile-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                maxLength={254}
                required
                className={FIELD}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="profile-current" className="text-xs font-medium">
                Текущий пароль
              </label>
              <input
                id="profile-current"
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                autoComplete="current-password"
                placeholder="Нужен для смены почты или пароля"
                className={FIELD}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="profile-new" className="text-xs font-medium">
                Новый пароль
              </label>
              <input
                id="profile-new"
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                placeholder="Оставьте пустым, чтобы не менять"
                className={FIELD}
              />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" size="sm" disabled={profileBusy || email.trim().length === 0}>
                {profileBusy ? "Сохраняю…" : "Сохранить профиль"}
              </Button>
            </div>
          </form>
        </section>
      ) : null}

      <PlanPanel currentPlan={me.user ? budgetPlanFromDb(me.user.plan) : null} />

      {me.user ? (
        <section className={CARD}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium">Лицензия преподавателя</p>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
                {license
                  ? `Лицензия «${license.kindName}» действует до ${new Date(license.validUntil).toLocaleDateString("ru-RU")}: можно вести классы и печатать личные ключи учеников внутри класса.`
                  : "Классы и личные ключи учеников открывает лицензия: после оплаты введите ключ лицензии в блоке активации ниже — право создавать классы появится сразу, а места для учеников будут видны в классе."}
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-border/60 px-3 py-1 text-xs">
              {license
                ? `${license.kindName} · свободно ${license.seatsLeft} из ${license.seats}`
                : "Нет активной лицензии"}
            </span>
          </div>

          {license ? (
            <p className="mt-3 text-xs leading-5 text-muted-foreground">
              Выдано ключей учеников: {license.issuedKeys}.{" "}
              <Link href="/classes" className="text-foreground underline underline-offset-4">
                К классам →
              </Link>
            </p>
          ) : (
            <a href="#plans" className="mt-3 inline-block text-xs text-foreground underline underline-offset-4">
              Условия для преподавателя, ВУЗа и компании →
            </a>
          )}
        </section>
      ) : null}

      <section className={CARD}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Генерация задач</p>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              {!me.user
                ? "Генератор задач доступен после входа на тарифах Pro или Team."
                : hasTaskGeneration
                  ? "Личная генерация задач включена: она не расходует недельную квоту токенов."
                  : "Личная генерация задач включена в тарифы Pro и Team. Преподаватели генерируют задания в админке класса."}
            </p>
          </div>
          <span className="rounded-full border border-border/60 px-3 py-1 text-xs">
            {hasTaskGeneration ? "Включена" : "Не подключена"}
          </span>
        </div>
        {!hasTaskGeneration ? (
          <a
            href="#plans"
            className="mt-3 inline-block text-xs text-foreground underline underline-offset-4"
          >
            Посмотреть тарифы →
          </a>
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
            решено задач: {solvedTasks}
          </p>
        </div>
      </section>

      <section className={CARD}>
        <p className="text-sm font-medium">Ключ активации</p>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          Одно поле на три вида кода. Ключ лицензии («CODESAGE-LIC-…» — его присылают после оплаты)
          открывает право создавать классы и места для учеников. Личный ключ ученика
          («CODESAGE-…», его печатает преподаватель внутри класса) даёт тариф и запись в класс.
          Токен тестировщика включает тариф «Тестировщик» и не тратится. Все коды одноразовые —
          не передавайте их другим.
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
              placeholder="CODESAGE-LIC-…, CODESAGE-… или токен тестировщика"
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
          <Link href="/classes" className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Классы
          </Link>
          <Link href="/settings" className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Настройки устройства
          </Link>
          <a href="#plans" className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Тарифы
          </a>
        </div>
      </section>
    </div>
  );
}
