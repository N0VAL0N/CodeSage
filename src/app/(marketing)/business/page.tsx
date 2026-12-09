import type { Metadata } from "next";
import Link from "next/link";
import { FileSearch, KeyRound, Lock, ScanSearch, ShieldCheck, Users } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Бизнесу",
  description:
    "CodeSage для компаний: маскирование секретов до отправки, политика проекта, подписанные переопределения и аудит-отчёт без запросов к модели.",
};

const steps = [
  {
    title: "Разбор на устройстве",
    description: "Проект парсится локально: сырые значения не покидают рабочую машину.",
  },
  {
    title: "Маска и skeleton в модель",
    description:
      "В запрос уходит структура и обезличенный код. Использование данных для обучения отключено по умолчанию.",
  },
  {
    title: "Политика и след",
    description:
      "Ручные разблокировки фиксируются, отчёт и аудит-трейл выгружаются для ИБ-отдела.",
  },
];

const impact = [
  {
    icon: Users,
    title: "Shadow AI уже в компании",
    description:
      "Запрет Copilot и Claude не мешает сотрудникам фотографировать экраны на личный телефон.",
  },
  {
    icon: Lock,
    title: "Запрет не оставляет следов",
    description:
      "Политика «нельзя» не отвечает на вопрос «что уже утекло», когда этот вопрос задаёт заказчик или проверка.",
  },
  {
    icon: ShieldCheck,
    title: "Нужны доказательства, а не правила",
    description:
      "ИБ-отделу нужен отчёт: что уходило в модели, что было скрыто и кто открыл доступ вручную.",
  },
];

const deliverables = [
  {
    icon: ScanSearch,
    title: "AST-разбор на устройстве",
    description:
      "Парсер находит функции, константы, строки и их значения до отправки. В модель уходит обезличенный skeleton.",
  },
  {
    icon: KeyRound,
    title: "Маскер L1 неотключаем",
    description:
      ".env, API-ключи, строки подключения к БД, телефоны, карты и паспорта блокируются автоматически.",
  },
  {
    icon: FileSearch,
    title: "Политика проекта в .md",
    description:
      "Компания заранее декларирует, что модели смотреть нельзя. Файл входит в кэш-префикс и работает в каждом запросе.",
  },
  {
    icon: ShieldCheck,
    title: "Аудит-отчёт без запросов к LLM",
    description:
      "Что ушло, что скрыто, объёмы, категории, хэши вместо сырого кода. Собирается на этапе маскировки.",
  },
];

export default function BusinessPage() {
  return (
    <>
      <section className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-6 py-20 sm:py-24">
          <p className="text-sm font-medium text-muted-foreground">CodeSage для компаний</p>
          <h1 className="mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Разрешите нейросети — и докажите, что наружу уходит
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-muted-foreground">
            CodeSage — контролируемый контур работы с ИИ: маскирование секретов до отправки,
            подписанные переопределения и аудит-отчёт без единого запроса к модели.
          </p>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <Link href="/app" className={cn(buttonVariants({ size: "lg" }), "h-11 px-6")}>
              Запросить пилот
            </Link>
            <Link
              href="/security"
              className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 px-6")}
            >
              Контур безопасности
            </Link>
          </div>
        </div>
      </section>

      <section className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Покупает не мотивация, а ИБ-отдел
          </h2>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {impact.map((item) => (
              <div key={item.title} className="rounded-2xl border border-border/60 p-6">
                <item.icon className="size-5" aria-hidden />
                <p className="mt-4 font-medium">{item.title}</p>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-b border-border/60 bg-muted/30">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Готовая AI-политика из коробки
          </h2>
          <div className="mt-10 grid gap-4 sm:grid-cols-2">
            {deliverables.map((item) => (
              <div key={item.title} className="rounded-2xl border border-border/60 bg-background p-6">
                <item.icon className="size-5" aria-hidden />
                <p className="mt-4 font-medium">{item.title}</p>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Как это работает
          </h2>
          <ol className="mt-10 grid gap-6 md:grid-cols-3">
            {steps.map((step, index) => (
              <li key={step.title} className="rounded-2xl border border-border/60 p-6">
                <p className="text-sm font-medium text-muted-foreground">Шаг {index + 1}</p>
                <p className="mt-3 font-medium">{step.title}</p>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{step.description}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Юридический контур
          </h2>
          <ul className="mt-8 max-w-3xl space-y-4 text-sm leading-6 text-muted-foreground">
            <li>
              Аккаунты (логин, почта, оплата) обрабатываются в облаках на территории РФ — одно
              уведомление в РКН.
            </li>
            <li>
              В модель уходит обезличенный skeleton и маскированный код: сырые значения не покидают
              устройство. Обезличивание опирается на документированную методику и оценку риска
              реидентификации.
            </li>
            <li>
              Передачу в КНР сверяем с действующей редакцией перечня стран с адекватной защитой
              (приказ РКН № 128): уведомление подаётся до передачи.
            </li>
            <li>
              Оператором персональных данных остаётся компания — CodeSage даёт ей доказуемый
              аудит-трейл, которого раньше не было.
            </li>
            <li>
              Ручное переопределение маски фиксируется подписью: кто, когда и что именно открыл.
            </li>
          </ul>
          <p className="mt-8 max-w-3xl text-sm text-muted-foreground">
            Декларация продукта: персональные данные не покидают РФ.
          </p>
        </div>
      </section>

      <section className="border-b border-border/60 bg-muted/30">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Пилот: 5 разработчиков, 2 недели
          </h2>
          <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
            Пилот стартует вместе с первой версией продукта. Внутри — маскирование секретов,
            политика проекта и отчёт для ИБ-отдела.
          </p>
          <div className="mt-8">
            <Link href="/app" className={cn(buttonVariants({ size: "lg" }), "h-11 px-6")}>
              Хочу в пилот
            </Link>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            MVP в разработке: очередь пилота открыта.
          </p>
        </div>
      </section>
    </>
  );
}
