import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";
import { Faq } from "@/components/marketing/Faq";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Цены",
  description:
    "Free для первого диагноза, Pro для регулярных сессий, Generator для своих задач, Team для компаний с требованиями ИБ. Оплата СБП и картой.",
};

const plans = [
  {
    name: "Free",
    price: "0 ₽",
    period: "навсегда",
    description: "Проверить подход на своём проекте и получить первый диагноз.",
    features: [
      "1 проект, один дефект за раз",
      "3 сессии с наставником в месяц",
      "Сократический уровень строгости",
      "Аудит кода без LLM",
      "XP и стрик",
    ],
    cta: "Начать бесплатно",
    href: "/app",
    highlight: false,
  },
  {
    name: "Pro",
    price: "499 ₽",
    period: "в месяц",
    description: "Для тех, кто разбирает свой вайб-код регулярно и хочет понимать, а не переписывать.",
    features: [
      "5 проектов",
      "150 сессий в месяц",
      "Все три уровня строгости",
      "Сертификат по закрытым задачам",
      "Аудит-трейл за 30 дней",
      "Приоритетная поддержка в чате",
    ],
    cta: "Подключить Pro",
    href: "/app",
    highlight: true,
  },
  {
    name: "Generator",
    price: "890 ₽",
    period: "в месяц",
    description: "Для тех, кому нужны свои задачи под конкретную тему, стек и уровень.",
    features: [
      "Личная генерация задач без дневного счётчика",
      "Стек: JavaScript, TypeScript, React",
      "Уровни Junior / Middle / Senior",
      "Стартовый код и скрытые тесты",
      "Задача открывается в песочнице",
      "Генератор для преподавателя в админке класса",
    ],
    cta: "Подключить Generator",
    href: "/app",
    highlight: false,
  },
  {
    name: "Team",
    price: "по запросу",
    period: "от 5 разработчиков",
    description: "Для компаний, где ИБ-отдел задаёт вопросы раньше, чем разработчики начинают пробовать.",
    features: [
      "Политика проекта (.md) и подпись переопределений",
      "Аудит-трейл и выгрузка за 12 месяцев",
      "Командный отчёт по прогрессу",
      "Свои задачи из кода компании",
      "Счёт и договор, NDA",
      "Пилот на 5 разработчиков",
    ],
    cta: "Запросить пилот",
    href: "/business",
    highlight: false,
  },
];

const comparison = [
  { feature: "Сессии с наставником", free: "3 / мес", pro: "150 / мес", generator: "150 / мес", team: "по квоте" },
  { feature: "Проекты", free: "1", pro: "5", generator: "5", team: "без ограничений" },
  { feature: "Уровни строгости", free: "сократический", pro: "все три", generator: "все три", team: "все три" },
  { feature: "Аудит кода без LLM", free: "да", pro: "да", generator: "да", team: "да" },
  { feature: "Задачи из каталога", free: "20", pro: "все", generator: "все", team: "все + свои" },
  { feature: "Личная генерация задач", free: "—", pro: "—", generator: "без счётчика", team: "по квоте" },
  { feature: "XP, стрики, уровни", free: "да", pro: "да", generator: "да", team: "да" },
  { feature: "Сертификат", free: "—", pro: "да", generator: "да", team: "да + отчёт" },
  { feature: "Политика проекта (.md)", free: "—", pro: "—", generator: "—", team: "да" },
  { feature: "Подпись переопределений", free: "—", pro: "—", generator: "—", team: "да" },
  { feature: "Аудит-трейл", free: "—", pro: "30 дней", generator: "30 дней", team: "12 месяцев" },
  { feature: "Оплата", free: "—", pro: "СБП, карта", generator: "СБП, карта", team: "счёт, договор" },
  { feature: "Поддержка", free: "чат", pro: "чат 24 ч", generator: "чат 24 ч", team: "выделенный канал" },
];

const faq = [
  {
    question: "Нужна ли карта для Free?",
    answer:
      "Нет. Free не требует платёжных данных и не превращается в триал: три сессии в месяц остаются бесплатными без срока.",
  },
  {
    question: "Как оплатить Pro?",
    answer:
      "СБП и карты «Мир». Чек приходит на почту, подписка продлевается вручную или автоматически — как удобнее. Для компаний есть счёт и договор.",
  },
  {
    question: "Почему 499 ₽, а не 2 000 ₽, как у всех?",
    answer:
      "Потому что сессия стоит нам около 0,5–1 ₽: мы отправляем структуру кода, а не файлы, и переиспользуем неизменную часть контекста через кэш. Маржа есть, цена держится.",
  },
  {
    question: "Что будет с прогрессом, если отменю подписку?",
    answer:
      "Прогресс, XP и история остаются на аккаунте. Закрывается только доступ к сессиям сверх лимита Free — вернуться можно в любой момент.",
  },
  {
    question: "Можно вернуть деньги?",
    answer:
      "Да, в первые 7 дней после оплаты — без объяснений. Дальше возврат пропорционально неиспользованному периоду, если подписка не была в активной работе.",
  },
  {
    question: "Как купить Team на компанию?",
    answer:
      "Пилот на 5 разработчиков: счёт, договор, NDA и помощь с внутренним согласованием у ИБ. Стоимость фиксируется на пилот и на первый год после него.",
  },
];

export default function PricingPage() {
  return (
    <>
      <section className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-6 py-20 sm:py-24">
          <p className="text-sm font-medium text-muted-foreground">Цены</p>
          <h1 className="mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            490 ₽ в месяц за сессии, а не за «доступ к AI»
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-muted-foreground">
            Цена держится, потому что сессия обходится нам примерно в 0,5–1 ₽. Free остаётся
            бесплатным без карты и без срока.
          </p>
        </div>
      </section>

      <section className="border-b border-border/60 bg-muted/30">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {plans.map((plan) => (
              <div
                key={plan.name}
                className={cn(
                  "flex flex-col rounded-3xl border bg-background p-8",
                  plan.highlight
                    ? "border-foreground/25 ring-1 ring-foreground/10"
                    : "border-border/60",
                )}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
                    {plan.name}
                  </h2>
                  {plan.highlight ? (
                    <span className="rounded-full bg-foreground px-2 py-0.5 text-xs text-background">
                      популярный
                    </span>
                  ) : null}
                </div>
                <p className="mt-6 text-4xl font-semibold tracking-tight">{plan.price}</p>
                <p className="mt-1 text-sm text-muted-foreground">{plan.period}</p>
                <p className="mt-4 text-sm leading-6 text-muted-foreground">{plan.description}</p>
                <ul className="mt-6 flex-1 space-y-3 text-sm">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex gap-3">
                      <Check className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
                <Link
                  href={plan.href}
                  className={cn(
                    buttonVariants({
                      variant: plan.highlight ? "default" : "outline",
                      size: "lg",
                    }),
                    "mt-8 h-11 w-full",
                  )}
                >
                  {plan.cta}
                </Link>
              </div>
            ))}
          </div>
          <p className="mt-6 text-sm text-muted-foreground">
            Цены в рублях, включая НДС. Для компаний — счёт и договор, оплата по факту закрывающих
            документов.
          </p>
          <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-dashed border-border/60 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium">Другие тарифы</p>
              <p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">
                Список не ограничивается тремя: образование, self-hosted и корпоративный контур
                добавляются по запросу — под них мы считаем цену отдельно.
              </p>
            </div>
            <Link
              href="/business"
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "h-11 shrink-0 px-6",
              )}
            >
              Спросить про свой тариф
            </Link>
          </div>
        </div>
      </section>

      <section className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Что входит в тариф
          </h2>
          <div className="mt-10 overflow-x-auto rounded-2xl border border-border/60">
            <table className="w-full min-w-[54rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border/60 text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="p-4 font-medium">Возможность</th>
                  <th className="p-4 font-medium">Free</th>
                  <th className="p-4 font-medium">Pro</th>
                  <th className="p-4 font-medium">Generator</th>
                  <th className="p-4 font-medium">Team</th>
                </tr>
              </thead>
              <tbody>
                {comparison.map((row) => (
                  <tr key={row.feature} className="border-b border-border/40 last:border-b-0">
                    <td className="p-4 font-medium">{row.feature}</td>
                    <td className="p-4 text-muted-foreground">{row.free}</td>
                    <td className="p-4">{row.pro}</td>
                    <td className="p-4">{row.generator}</td>
                    <td className="p-4 text-muted-foreground">{row.team}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <Faq
        items={faq}
        title="Вопросы про оплату"
        description="Если нужна смета или договор под закупку — напиши, пришлём в тот же день."
      />

      <section>
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <div className="flex flex-col items-start justify-between gap-6 rounded-3xl border border-border/60 bg-muted/30 p-10 md:flex-row md:items-center">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
                Сначала диагноз — потом решение
              </h2>
              <p className="mt-3 max-w-xl text-muted-foreground">
                Загрузи проект и посмотри, что найдётся. Это бесплатно и не требует карты.
              </p>
            </div>
            <Link href="/app" className={cn(buttonVariants({ size: "lg" }), "h-11 shrink-0 px-6")}>
              Открыть workspace
            </Link>
          </div>
        </div>
      </section>

    </>
  );
}


