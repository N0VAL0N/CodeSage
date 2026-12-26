"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";

/**
 * Форма входа и регистрации — одна на два режима.
 *
 * Пароль и почта не валидируются на клиенте: правила живут на сервере
 * (`src/lib/core/auth/validation.ts`), а форма показывает его текст дословно.
 * Так на экране и в API всегда одинаковые требования.
 */

export type AuthMode = "login" | "register";

const FIELD =
  "w-full rounded-lg border border-border/60 bg-background px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50";

export function AuthForm({ mode }: { mode: AuthMode }) {
  const router = useRouter();
  const formId = useId();
  const isRegister = mode === "register";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isRegister ? { email, password, name } : { email, password }),
      });

      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        setError(data.error ?? "Не получилось: попробуйте ещё раз.");
        return;
      }

      // replace, а не push: «назад» из /home не должна возвращать в форму.
      router.replace("/home");
      router.refresh();
    } catch {
      setError("Сеть недоступна: проверьте соединение и попробуйте снова.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${formId}-email`} className="text-sm font-medium">
          Почта
        </label>
        <input
          id={`${formId}-email`}
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="email"
          required
          className={FIELD}
        />
      </div>

      {isRegister ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${formId}-name`} className="text-sm font-medium">
            Как вас зовут <span className="text-muted-foreground">(необязательно)</span>
          </label>
          <input
            id={`${formId}-name`}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="name"
            maxLength={80}
            className={FIELD}
          />
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${formId}-password`} className="text-sm font-medium">
          Пароль
        </label>
        <input
          id={`${formId}-password`}
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete={isRegister ? "new-password" : "current-password"}
          required
          minLength={isRegister ? 8 : undefined}
          className={FIELD}
        />
        {isRegister ? (
          <p className="text-xs text-muted-foreground">Минимум 8 символов. Сложность не проверяем.</p>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <Button type="submit" disabled={pending} size="lg">
        {pending ? "Отправляем…" : isRegister ? "Создать аккаунт" : "Войти"}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        {isRegister ? (
          <>
            Аккаунт уже есть?{" "}
            <Link href="/login" className="text-foreground underline underline-offset-4">
              Войти
            </Link>
          </>
        ) : (
          <>
            Впервые здесь?{" "}
            <Link href="/register" className="text-foreground underline underline-offset-4">
              Создать аккаунт
            </Link>
          </>
        )}
      </p>
    </form>
  );
}
