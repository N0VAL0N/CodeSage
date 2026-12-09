import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Как это работает",
  description:
    "Песочница с AI-наставником в сократическом режиме: разбор реальных дефектов, три уровня строгости и сертификат, который проверяет понимание.",
};

export default function HowItWorksPage() {
  return (
    <section className="mx-auto w-full max-w-6xl px-6 py-24">
      <h1 className="text-3xl font-semibold tracking-tight">Как это работает</h1>
      <p className="mt-4 max-w-xl text-muted-foreground">
        Разбор этой страницы в работе: цикл задачи с наставником, контекст-менеджер и три уровня
        строгости.
      </p>
    </section>
  );
}
