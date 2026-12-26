import type { Metadata } from "next";

import { SupportChat } from "@/components/app/SupportChat";

export const metadata: Metadata = {
  title: "Поддержка",
  description: "Бот поддержки CodeSage: тарифы, квоты, ключи вуза, классы, прогресс и предпросмотр.",
};

export default function SupportPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <header>
        <p className="text-sm text-muted-foreground">Помощь</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Поддержка</h1>
        <p className="mt-3 max-w-2xl text-muted-foreground">
          Бот отвечает по базе знаний продукта: частые вопросы закрывает мгновенный FAQ, остальные —
          модель с теми же фактами. Оплата, счета и возврат оформляются через поддержку.
        </p>
      </header>

      <SupportChat />
    </div>
  );
}
