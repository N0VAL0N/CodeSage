import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Безопасность",
  description:
    "AST-маскировка на устройстве, неотключаемый маскер L1, подписанные переопределения и аудит-отчёт без запросов к модели.",
};

export default function SecurityPage() {
  return (
    <section className="mx-auto w-full max-w-6xl px-6 py-24">
      <h1 className="text-3xl font-semibold tracking-tight">Безопасность</h1>
      <p className="mt-4 max-w-xl text-muted-foreground">
        Что уходит в модель, что остаётся на устройстве и как выглядит аудит-трейл — подробная версия
        этой страницы в работе.
      </p>
    </section>
  );
}
