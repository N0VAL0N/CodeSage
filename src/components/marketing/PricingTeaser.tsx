import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const plans = [
  {
    name: "Free",
    price: "0 ₽",
    period: null,
    note: "Диагноз и первый опыт",
    features: [
      "Аудит собственного вайб-проекта",
      "3 задачи с наставником",
      "Отчёт по найденным дефектам",
    ],
    cta: { href: "/app", label: "Разобрать проект" },
    highlighted: false,
  },
  {
    name: "Pro",
    price: "от 490 ₽",
    period: "/ мес",
    note: "Для тех, кто учится сам",
    features: [
      "20 сессий наставника в месяц",
      "3 уровня строгости",
      "XP, уровни и стрики",
      "Сертификат со скрытыми тестами",
    ],
    cta: { href: "/app", label: "Начать учиться" },
    highlighted: true,
  },
  {
    name: "Team",
    price: "по запросу",
    period: null,
    note: "Для ИБ и CTO",
    features: [
      "Маскер L1 на всю команду",
      "Политика проекта в .md",
      "Аудит-трейл и подпись переопределений",
      "Пилот на 5 разработчиков",
    ],
    cta: { href: "/business", label: "Запросить пилот" },
    highlighted: false,
  },
];

export function PricingTeaser() {
  return (
    <section className="border-b border-border/60">
      <div className="mx-auto w-full max-w-6xl px-6 py-20">
        <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          Дешевле, чем один вечер с ментором
        </h2>
        <p className="mt-4 max-w-2xl text-muted-foreground">
          Сессия наставника обходится нам примерно в $0,006 — поэтому подписка стоит как два кофе,
          а не как курс.
        </p>
        <div className="mt-12 grid gap-4 lg:grid-cols-3">
          {plans.map((plan) => (
            <div
              key={plan.name}
              className={cn(
                "flex flex-col rounded-2xl border p-6",
                plan.highlighted ? "border-foreground/30 bg-muted/40" : "border-border/60"
              )}
            >
              <p className="text-sm font-medium text-muted-foreground">{plan.name}</p>
              <p className="mt-4 text-3xl font-semibold tracking-tight">
                {plan.price}
                {plan.period ? (
                  <span className="text-base font-normal text-muted-foreground"> {plan.period}</span>
                ) : null}
              </p>
              <p className="mt-2 text-sm text-muted-foreground">{plan.note}</p>
              <ul className="mt-6 flex-1 space-y-3 text-sm text-muted-foreground">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex gap-3">
                    <span
                      aria-hidden
                      className="mt-2.5 size-1.5 shrink-0 rounded-full bg-foreground/40"
                    />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              <Link
                href={plan.cta.href}
                className={cn(
                  buttonVariants({
                    variant: plan.highlighted ? "default" : "outline",
                    size: "lg",
                  }),
                  "mt-8 h-11 w-full"
                )}
              >
                {plan.cta.label}
              </Link>
            </div>
          ))}
        </div>
        <p className="mt-8 text-sm text-muted-foreground">
          Оплата в рублях через СБП. Цены уточняются: MVP в разработке.
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <p className="text-sm text-muted-foreground">
            Тарифов будет больше: образование, self-hosted, корпоративный контур.
          </p>
          <Link
            href="/pricing"
            className="text-sm font-medium underline underline-offset-4 hover:no-underline"
          >
            Другие тарифы
          </Link>
        </div>
      </div>
    </section>
  );
}

