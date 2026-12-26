import type { Metadata } from "next";

import { AuthForm } from "@/components/auth/AuthForm";

export const metadata: Metadata = {
  title: "Регистрация",
  description: "Создание аккаунта CodeSage: классы, ключи вуза и сохранённый прогресс.",
};

export default function RegisterPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold tracking-tight">Создать аккаунт</h1>
        <p className="text-sm text-muted-foreground">
          Прогресс и классы начнут сохраняться. Гостевой режим останется доступен и без аккаунта.
        </p>
      </div>
      <AuthForm mode="register" />
    </div>
  );
}
