import type { Metadata } from "next";

import { ProfilePanel } from "@/components/app/ProfilePanel";

export const metadata: Metadata = {
  title: "Профиль",
  description: "Аккаунт CodeSage: тариф, прогресс, активация ключа вуза.",
};

export default function ProfilePage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <header>
        <p className="text-sm text-muted-foreground">Аккаунт</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Профиль</h1>
        <p className="mt-3 max-w-2xl text-muted-foreground">
          Кто вошёл, какой тариф действует и сколько XP набрано. Ключ вуза привязывается к
          аккаунту и поднимает тариф.
        </p>
      </header>

      <ProfilePanel />
    </div>
  );
}
