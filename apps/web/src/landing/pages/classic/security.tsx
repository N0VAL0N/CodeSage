import type { Metadata } from "next";
import Link from "next/link";
import { FileSearch, KeyRound, Lock, ScanSearch, ShieldCheck } from "lucide-react";
import { DataFlow } from "@/landing/components/classic/DataFlow";
import { Faq } from "@/landing/components/classic/Faq";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Безопасность",
  description:
    "Что уходит в модель, а что остаётся на устройстве: AST-маскировка, неотключаемый маскер L1, политика проекта, подписанные переопределения и аудит-отчёт без запросов к LLM.",
};

const stays = [
  "Исходные значения секретов: ключи, пароли, строки подключения к БД",
  "Содержимое .env и переменных окружения",
  "Персональные данные в строках, фикстурах и тестах",
  "Полные тела функций — в модель уходит только структура",
];

const leaves = [
  "Обезличенный skeleton: сигнатуры, импорты, типы, дерево вызовов",
  "Маскированный код с placeholder'ами вместо значений",
  "Политика проекта и состояние плана задачи",
  "Твои вопросы наставнику",
];

const categories = [
  {
    name: ".env и переменные окружения",
    detect: "Обращения к process.env и файлы .env",
    action: "Маскируется целиком",
    override: "Нет",
  },
  {
    name: "API-ключи и токены",
    detect: "Имена переменных (*_KEY, *_TOKEN, *_SECRET) и литералы по префиксам",
    action: "Блокируется",
    override: "Только с подписью",
  },
  {
    name: "Строки подключения к БД",
    detect: "URL с учётными данными, DSN",
    action: "Блокируется",
    override: "Только с подписью",
  },
  {
    name: "Персональные данные",
    detect: "Шаблоны: телефон, карта (проверка Луна), паспорт, СНИЛС",
    action: "Маскируется",
    override: "Только с подписью",
  },
  {
    name: "Тела функций",
    detect: "Реализация вместо сигнатуры",
    action: "Заменяется skeleton",
    override: "Не требуется",
  },
  {
    name: "Пути из политики проекта",
    detect: "Список запрещённых файлов в .md",
    action: "Не отправляется",
    override: "Запрещено политикой",
  },
];

const guarantees = [
  {
    icon: ScanSearch,
    title: "Разбор до отправки",
    description:
      "AST строится на устройстве: функции, константы и строки находятся раньше, чем что-либо покинет вкладку.",
  },
  {
    icon: Lock,
    title: "Маскер L1 неотключаем",
    description:
      "Политика компании решает, что можно разблокировать, но отключить сам слой маскировки нельзя — ни флагом, ни тарифом.",
  },
  {
    icon: KeyRound,
    title: "Переопределение под подписью",
    description:
      "Разблокировка конкретного блока фиксируется: кто, когда, что именно открыл и на каком основании.",
  },
  {
    icon: ShieldCheck,
    title: "Аудит без запросов к LLM",
    description:
      "Отчёт собирается на этапе маскировки. Ноль обращений к модели — отчёт нельзя ни «подсказать», ни исказить промптом.",
  },
];

const limits = [
  "Не заменяем ревью человека: маскер работает по структуре и правилам, спорные случаи проверяются вручную.",
  "Не обещаем нулевой риск реидентификации по фрагментам кода: методика обезличивания документирована, но оценка риска — совместная работа с ИБ заказчика.",
  "Не храним сырые значения секретов на сервере: восстановление placeholder'ов происходит на устройстве, поэтому потеря локального состояния означает потерю маппинга.",
  "Не подменяем юриста: документы и уведомления готовим вместе с заказчиком, оператором персональных данных остаётся компания.",
];

const faq = [
  {
    question: "Код действительно не покидает устройство?",
    answer:
      "Сырые значения — да. В модель уходит обезличенный skeleton и маскированный код: структура, сигнатуры, имена. Поэтому мы говорим «секреты не уходят», а не «код не уходит» — честно и проверяемо.",
  },
  {
    question: "Кто хранит аккаунты и платёжные данные?",
    answer:
      "Аккаунты (логин, почта, счёт) обрабатываются в облаке на территории РФ — это классическая обработка с одним уведомлением в РКН. Секреты из кода там не появляются никогда.",
  },
  {
    question: "Можно ли отключить маскировку ради скорости?",
    answer:
      "Нет. L1 неотключаем. Компания может разрешить разблокировку конкретного блока — но каждое такое событие подписывается и попадает в журнал.",
  },
  {
    question: "Что произойдёт при инциденте?",
    answer:
      "В журнале видно, что именно уходило в модель, в каком объёме и кто открывал блоки вручную. Отчёт выгружается за период и передаётся ИБ-отделу или проверяющему.",
  },
  {
    question: "Работает ли это с моим стеком?",
    answer:
      "MVP — JavaScript и TypeScript: React, Vue, Node. Для этих стеков места хранения данных известны заранее: константы, env, запросы к БД. Другие языки — после подтверждения спроса.",
  },
];

const auditSample = `{
  "session": "s_8f12",
  "project": "vibe-shop",
  "model": "deepseek-flash",
  "sent": { "tokens": 21400, "files": 12 },
  "masked": { "secrets": 7, "pii": 3, "env": 2 },
  "categories": ["api_key", "db_dsn", "phone"],
  "overrides": [],
  "llm_requests": 0
}`;

export default function SecurityPage() {
  return (
    <>
      <section className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-6 py-20 sm:py-24">
          <p className="text-sm font-medium text-muted-foreground">Безопасность</p>
          <h1 className="mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Секреты не покидают устройство
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-muted-foreground">
            Маскировка включается до отправки и не выключается политикой. В модель уходит структура
            кода, а не твои ключи, пароли и персональные данные.
          </p>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <Link href="/home" className={cn(buttonVariants({ size: "lg" }), "h-11 px-6")}>
              Проверить на своём проекте
            </Link>
            <Link
              href="/business"
              className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 px-6")}
            >
              Для ИБ-отдела
            </Link>
          </div>
        </div>
      </section>

      <section className="border-b border-border/60 bg-muted/30">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Что остаётся, а что уходит
          </h2>
          <p className="mt-4 max-w-2xl text-muted-foreground">
            Граница проходит по значениям: структура кода уходит, содержимое — нет.
          </p>
          <div className="mt-10">
            <DataFlow
              stays={stays}
              leaves={leaves}
              note="Правило простое: если строка содержит значение, которое нельзя показывать в чужом логе, — она маскируется."
            />
          </div>
        </div>
      </section>

      <section className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Категории данных и что с ними делаем
          </h2>
          <p className="mt-4 max-w-2xl text-muted-foreground">
            Политика проекта определяет исключения, но не отменяет базовые правила.
          </p>
          <div className="mt-10 overflow-x-auto">
            <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border/60 text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="py-3 pr-6 font-medium">Категория</th>
                  <th className="py-3 pr-6 font-medium">Как находим</th>
                  <th className="py-3 pr-6 font-medium">Действие</th>
                  <th className="py-3 font-medium">Разблокировка</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((row) => (
                  <tr key={row.name} className="border-b border-border/40 align-top">
                    <td className="py-4 pr-6 font-medium">{row.name}</td>
                    <td className="py-4 pr-6 text-muted-foreground">{row.detect}</td>
                    <td className="py-4 pr-6">{row.action}</td>
                    <td className="py-4 text-muted-foreground">{row.override}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Как это устроено
          </h2>
          <div className="mt-10 grid gap-4 sm:grid-cols-2">
            {guarantees.map((item) => (
              <div key={item.title} className="rounded-2xl border border-border/60 p-6">
                <item.icon className="size-5 text-muted-foreground" strokeWidth={1.75} />
                <h3 className="mt-4 font-medium">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-b border-border/60 bg-muted/30">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-6 py-20 lg:grid-cols-2 lg:items-center">
          <div>
            <FileSearch className="size-5 text-muted-foreground" strokeWidth={1.75} />
            <h2 className="mt-4 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
              Аудит-отчёт, который собирается без модели
            </h2>
            <p className="mt-4 text-muted-foreground">
              Каждая сессия оставляет запись: сколько ушло, что было замаскировано, кто открывал блоки
              вручную. Отчёт выгружается за период и прикладывается к внутреннему согласованию.
            </p>
            <ul className="mt-6 space-y-3 text-sm text-muted-foreground">
              <li>Ноль обращений к LLM при формировании отчёта</li>
              <li>Хэши содержимого вместо самого содержимого</li>
              <li>Ручные разблокировки — с основанием и подписью</li>
            </ul>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-border/60 bg-background p-6">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">audit.json</p>
            <pre className="mt-4 font-mono text-xs leading-6 text-muted-foreground">
              <code>{auditSample}</code>
            </pre>
          </div>
        </div>
      </section>

      <section className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Чего мы не обещаем
          </h2>
          <p className="mt-4 max-w-2xl text-muted-foreground">
            Честные ограничения важнее красивых гарантий: с ними проще пройти внутреннее согласование.
          </p>
          <ul className="mt-10 grid max-w-4xl gap-4">
            {limits.map((item) => (
              <li
                key={item}
                className="flex gap-3 rounded-xl border border-border/60 bg-muted/30 p-4 text-sm leading-6 text-muted-foreground"
              >
                <span aria-hidden className="mt-0.5 shrink-0 text-foreground">
                  —
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <Faq
        items={faq}
        title="Вопросы про безопасность"
        description="Если нужен ответ под конкретный регламент — напиши, разберём на созвоне."
      />

      <section>
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <div className="flex flex-col items-start justify-between gap-6 rounded-3xl border border-border/60 bg-muted/30 p-10 md:flex-row md:items-center">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
                Проверь на своём проекте
              </h2>
              <p className="mt-3 max-w-xl text-muted-foreground">
                Загрузи репозиторий: увидишь, какие файлы и строки маскируются, ещё до первого запроса
                к модели.
              </p>
            </div>
            <Link
              href="/home"
              className={cn(buttonVariants({ size: "lg" }), "h-11 shrink-0 px-6")}
            >
              Открыть workspace
            </Link>
          </div>
        </div>
      </section>


    </>
  );
}



