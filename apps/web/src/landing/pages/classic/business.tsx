import type { Metadata } from "next";
import Link from "next/link";
import { FileSearch, KeyRound, Lock, ScanSearch, ShieldCheck, Users } from "lucide-react";
import { Faq } from "@/landing/components/classic/Faq";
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

const vendorChecklist = [
  "В какую страну и какому провайдеру физически уходят данные",
  "Что именно попадает в промпт — можно ли увидеть пример запроса до покупки",
  "Где выполняется обезличивание и можно ли его отключить",
  "Используются ли данные для обучения и как это отключается технически",
  "Что пишется в журнал, сколько хранится и выгружается ли по требованию",
  "Кто может вручную разблокировать скрытые данные и остаётся ли подпись",
  "Как удаляются данные при расторжении и что происходит с бэкапами",
  "Подано ли вендором уведомление в РКН и как оформлена трансграничная передача",
];

const faq = [
  {
    question: "Мы уже запретили AI-инструменты. Зачем ещё один?",
    answer:
      "Запрет не оставляет следов: он не отвечает на вопрос «что уже утекло». CodeSage даёт журнал и обезличивание — то есть возможность разрешить AI там, где он реально ускоряет работу, не теряя контроль.",
  },
  {
    question: "Что конкретно уходит в модель?",
    answer:
      "Обезличенный skeleton: сигнатуры, типы, структура вызовов, плюс код с placeholder'ами. Сырые значения секретов и персональные данные остаются на устройстве, восстановление маски — тоже локально.",
  },
  {
    question: "Можете гарантировать, что данные не используются для обучения?",
    answer:
      "Технически — использованием данных для обучения управляет провайдер модели, поэтому это фиксируется договором и выбором провайдера с отключённым обучением. Юридически — мы передаём данные в обезличенном виде, что снимает сам предмет спора.",
  },
  {
    question: "Кто отвечает перед регулятором?",
    answer:
      "Оператором персональных данных остаётся компания. CodeSage выступает обработчиком по поручению: у нас есть политика проекта, аудит-трейл и выгрузка отчёта, чтобы это было доказуемо.",
  },
  {
    question: "Сколько занимает пилот и что нужно от нас?",
    answer:
      "Две недели и пять разработчиков. От вас — read-only доступ к репозиторию, один созвон с ИБ и человек, который разбирает дефекты вместе с нами. Отчёт и метрики отдаём в конце пилота.",
  },
  {
    question: "Если ИБ потребует self-hosted — что тогда?",
    answer:
      "Архитектура с самого начала строится вокруг абстракции провайдера модели: RF-only режим (GigaChat, YandexGPT) и развёртывание в контуре заказчика — следующий шаг, он не требует переписывания продукта.",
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
            <Link href="/home" className={cn(buttonVariants({ size: "lg" }), "h-11 px-6")}>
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

      <section className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <div className="grid gap-10 lg:grid-cols-[1fr_1.3fr]">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                Что запросить у любого AI-вендора — включая нас
              </h2>
              <p className="mt-4 text-muted-foreground">
                Этот список можно отдать в закупку как есть. На каждый пункт мы отвечаем в письменном
                виде до старта пилота, а не «на созвоне обсудим».
              </p>
            </div>
            <ol className="divide-y divide-border/60 border-y border-border/60">
              {vendorChecklist.map((item, index) => (
                <li key={item} className="flex gap-4 py-4 text-sm">
                  <span className="font-mono text-xs text-muted-foreground">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <Faq
        items={faq}
        title="Вопросы, которые задаёт ИБ"
        description="Не нашли свой вопрос — напишите, добавим ответ в этот список."
      />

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
            <Link href="/home" className={cn(buttonVariants({ size: "lg" }), "h-11 px-6")}>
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
