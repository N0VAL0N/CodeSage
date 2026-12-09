import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Цены",
  description:
    "Free для первого диагноза, Pro для регулярных сессий с наставником, Team для компаний с ИБ-требованиями.",
};

export default function PricingPage() {
  return (
    <section className="mx-auto w-full max-w-6xl px-6 py-24">
      <h1 className="text-3xl font-semibold tracking-tight">Цены</h1>
      <p className="mt-4 max-w-xl text-muted-foreground">
        Подробное сравнение тарифов, лимитов сессий и условий для команд — в работе. Кратко: Free,
        Pro от 490 ₽/мес, Team по запросу.
      </p>
    </section>
  );
}
