import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { PLAN_CATALOG, formatPlanPrice } from "@/lib/billing/catalog";
import { cn } from "@/lib/utils";

const plans = PLAN_CATALOG.map((entry) => ({
  name: entry.name,
  price: formatPlanPrice(entry.priceRub),
  period: entry.priceRub > 0 ? "/ мес" : null,
  note: entry.positioning,
  features: entry.features,
  cta: { href: entry.href, label: entry.cta },
  highlighted: entry.popular === true,
}));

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
        <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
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
          Оплата в рублях через СБП. Квоты недельные, сброс — в понедельник 00:00 UTC; при
          исчерпании доступна докупка пакета.
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <p className="text-sm text-muted-foreground">
            Нужен self-hosted, образование или корпоративный контур? Обсудим отдельно.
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

