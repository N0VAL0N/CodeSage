import Link from "next/link";

import {
  INSTITUTION_CATALOG,
  PLAN_CATALOG,
  TOKEN_TOP_UP,
  formatPlanPrice,
  institutionQuote,
  planEntry,
} from "@/lib/billing/catalog";
import { planLabel } from "@/lib/billing/plan";
import { pluralRu, type PluralForms } from "@/lib/client/plural";
import {
  DEFAULT_BUDGET_LIMITS,
  compactTokens,
  type BudgetPlan,
} from "@/lib/core/agent/budget";
import { cn } from "@/lib/utils";

const CARD = "rounded-2xl border border-border/60 p-5";

const PLACE_FORMS: PluralForms = ["место", "места", "мест"];

/** Объём, на котором показываем скидку за места: «100 мест → 340 ₽/место». */
const VOLUME_EXAMPLE_SEATS = 100;

interface PlanPanelProps {
  /** Тариф из аккаунта; `null` — гость (квоты считаются по IP с лимитом Free). */
  currentPlan: BudgetPlan | null;
}

/**
 * Тарифы внутри аккаунта: цены, недельные квоты и докупка видны без перехода
 * на маркетинговый лендинг. Единственный источник цифр — `catalog.ts`, поэтому
 * карточка в профиле не расходится с `/pricing` и бюджетной шкалой в чате.
 */
export function PlanPanel({ currentPlan }: PlanPanelProps) {
  const known =
    currentPlan !== null && currentPlan !== "unlimited" && currentPlan !== "tester";
  const current = known ? planEntry(currentPlan as BudgetPlan) : null;

  return (
    <section id="plans" className={cn(CARD, "scroll-mt-24")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Тарифы и квоты</p>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
            Недельная квота общая для агента и наставника: считаются новые токены, попадания в кэш
            её не расходуют. Сброс — в понедельник 00:00 UTC, при исчерпании доступна докупка.
          </p>
        </div>
        <span className="rounded-full border border-border/60 px-3 py-1 text-xs">
          {currentPlan === null ? "Гость · квоты по IP" : `Ваш тариф: ${planLabel(currentPlan)}`}
        </span>
      </div>

      {currentPlan === "unlimited" ? (
        <p className="mt-4 rounded-xl border border-border/60 bg-muted/40 p-3 text-sm leading-6">
          Для вашего аккаунта включён внутренний безлимит: лимит недели не исчерпывается, но расход
          всё равно считается и виден в чате.
        </p>
      ) : currentPlan === "tester" ? (
        <p className="mt-4 rounded-xl border border-border/60 bg-muted/40 p-3 text-sm leading-6">
          Тариф «Тестировщик»: {compactTokens(DEFAULT_BUDGET_LIMITS.tester)} токенов в неделю,
          личная генерация задач и все возможности продукта включены. Тариф не продаётся — он
          открывается токеном тестировщика в блоке активации ниже.
        </p>
      ) : current ? (
        <p className="mt-4 rounded-xl border border-border/60 bg-muted/40 p-3 text-sm leading-6">
          {planLabel(currentPlan as BudgetPlan)}: {compactTokens(current.weeklyTokens)} токенов в
          неделю (до {compactTokens(current.monthlyCeiling)} в месяц), {current.positioning.toLowerCase()}.
        </p>
      ) : (
        <p className="mt-4 rounded-xl border border-border/60 bg-muted/40 p-3 text-sm leading-6">
          Гостю доступен лимит Free: 1 проект, один дефект за раз и аудит кода без LLM. После входа
          квота считается по аккаунту.
        </p>
      )}

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {PLAN_CATALOG.map((plan) => {
          const active = currentPlan === plan.id;

          return (
            <article
              key={plan.id}
              className={cn(
                "flex flex-col rounded-2xl border p-4",
                active ? "border-foreground/40 bg-muted/40" : "border-border/60",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">{plan.name}</p>
                <div className="flex gap-1.5 text-[11px]">
                  {active ? (
                    <span className="rounded-full border border-foreground/30 px-2 py-0.5">
                      Ваш тариф
                    </span>
                  ) : null}
                  {plan.popular ? (
                    <span className="rounded-full border border-border/60 px-2 py-0.5 text-muted-foreground">
                      Популярный
                    </span>
                  ) : null}
                </div>
              </div>
              <p className="mt-3 text-2xl font-semibold tracking-tight">
                {formatPlanPrice(plan.priceRub)}
                <span className="text-sm font-normal text-muted-foreground"> {plan.unit}</span>
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{plan.positioning}</p>
              <p className="mt-3 font-mono text-[11px] text-muted-foreground">
                {compactTokens(plan.weeklyTokens)} / неделя · до {compactTokens(plan.monthlyCeiling)}{" "}
                / месяц
              </p>
              <ul className="mt-3 space-y-1.5 text-xs leading-5 text-muted-foreground">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex gap-2">
                    <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-foreground/40" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>

      <div className="mt-6">
        <p className="text-sm font-medium">Организациям: преподаватель, ВУЗ, компания</p>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
          Лицензия организации — это места, а не личный тариф: после оплаты приходит ключ лицензии
          («CODESAGE-LIC-…»), вы вводите его в блоке «Ключ активации» ниже — и появляется право
          создавать классы. Личные ключи учеников преподаватель печатает уже внутри класса, и ученик
          вводит такой ключ в своём профиле. Цена за место в месяц убывает с объёмом пакета, ниже —
          смета на минимальный пакет и пример на {pluralRu(VOLUME_EXAMPLE_SEATS, PLACE_FORMS)}.
        </p>

        <div className="mt-3 grid gap-4 md:grid-cols-3">
          {INSTITUTION_CATALOG.map((tariff) => {
            const base = institutionQuote(tariff.id, tariff.minSeats);
            const volume = institutionQuote(tariff.id, VOLUME_EXAMPLE_SEATS);
            const hasVolume = volume.perSeatRub < base.perSeatRub;

            return (
              <article
                key={tariff.id}
                className="flex flex-col rounded-2xl border border-border/60 p-4"
              >
                <p className="text-sm font-medium">{tariff.name}</p>
                <p className="mt-3 text-2xl font-semibold tracking-tight">
                  {formatPlanPrice(base.perSeatRub)}
                  <span className="text-sm font-normal text-muted-foreground">
                    {" "}
                    / место в месяц
                  </span>
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {pluralRu(base.seats, PLACE_FORMS)} · {formatPlanPrice(base.totalRub)} в месяц
                </p>
                {hasVolume ? (
                  <p className="mt-3 font-mono text-[11px] text-muted-foreground">
                    {pluralRu(volume.seats, PLACE_FORMS)} →{" "}
                    {formatPlanPrice(volume.perSeatRub)} / место
                  </p>
                ) : null}
                <p className="mt-3 text-xs leading-5 text-muted-foreground">
                  {tariff.positioning}
                </p>
                <ul className="mt-3 space-y-1.5 text-xs leading-5 text-muted-foreground">
                  {tariff.features.map((feature) => (
                    <li key={feature} className="flex gap-2">
                      <span
                        aria-hidden
                        className="mt-2 size-1 shrink-0 rounded-full bg-foreground/40"
                      />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-border/60 p-4 text-xs leading-5 text-muted-foreground">
        <p className="text-sm font-medium text-foreground">
          Докупка токенов: +{compactTokens(TOKEN_TOP_UP.tokens)} за {TOKEN_TOP_UP.priceRub} ₽
        </p>
        <p className="mt-1">
          Пакет действует до конца текущей недели и не меняет тариф. Оплата в рублях через СБП:
          подключение тарифа, докупка и счёт для команды оформляются через{" "}
          <Link href="/support" className="text-foreground underline underline-offset-4">
            поддержку
          </Link>
          .
        </p>
      </div>
    </section>
  );
}
