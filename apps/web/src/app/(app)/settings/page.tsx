import type { Metadata } from "next";

import { SettingsPanel } from "@/components/app/SettingsPanel";

export const metadata: Metadata = {
  title: "Настройки",
  description: "Режим воркспейса, контур агента, тема, раскладка и локальные данные.",
};

export default function SettingsPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <header>
        <p className="text-sm text-muted-foreground">Устройство</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Настройки</h1>
        <p className="mt-3 max-w-2xl text-muted-foreground">
          Всё на этой странице хранится в браузере: режим и раскладка воркспейса, контур агента
          и тема. Аккаунт и классы живут на сервере — их эти настройки не трогают.
        </p>
      </header>

      <SettingsPanel />
    </div>
  );
}
