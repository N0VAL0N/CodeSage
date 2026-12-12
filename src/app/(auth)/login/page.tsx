import type { Metadata } from "next";

import { AuthForm } from "@/components/auth/AuthForm";

export const metadata: Metadata = {
  title: "Вход",
  description: "Вход в аккаунт CodeSage: классы, ключи вуза и сохранённый прогресс.",
};

export default function LoginPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold tracking-tight">Вход</h1>
        <p className="text-sm text-muted-foreground">Почта и пароль, которые вы указали при регистрации.</p>
      </div>
      <AuthForm mode="login" />
    </div>
  );
}
