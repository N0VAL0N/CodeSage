import Link from "next/link";
import { KeyRound, Lock, ScanSearch, ShieldCheck } from "lucide-react";

const guarantees = [
  {
    icon: ScanSearch,
    title: "AST-разбор на устройстве",
    description:
      "Функции, константы, строки и их значения находятся до отправки: в модель уходит обезличенный skeleton, а не проект целиком.",
  },
  {
    icon: Lock,
    title: "Маскер L1 неотключаем",
    description:
      ".env, API-ключи, строки подключения к БД, телефоны, карты и паспорта блокируются автоматически — политикой это не выключается.",
  },
  {
    icon: KeyRound,
    title: "Переопределение — под подписью",
    description:
      "Компания решает, можно ли разблокировать конкретный блок. Каждое событие фиксируется: кто, когда и что именно открыл.",
  },
  {
    icon: ShieldCheck,
    title: "Аудит без запросов к LLM",
    description:
      "Отчёт собирается на этапе маскировки: что ушло, что скрыто, объёмы, категории и хэши вместо сырого кода.",
  },
];

export function SecurityTeaser() {
  return (
    <section className="border-b border-border/60 bg-muted/30">
      <div className="mx-auto w-full max-w-6xl px-6 py-20">
        <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          Секреты не уходят в модель
        </h2>
        <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
          Политика проекта в <code className="font-mono text-base">.md</code> декларирует, что
          модели смотреть нельзя, и входит в кэш-префикс. Маскировка детерминированная: мы знаем
          структуру кода, а не угадываем по строкам.
        </p>
        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          {guarantees.map((item) => (
            <div key={item.title} className="rounded-2xl border border-border/60 bg-background p-6">
              <item.icon className="size-5" aria-hidden />
              <p className="mt-4 font-medium">{item.title}</p>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.description}</p>
            </div>
          ))}
        </div>
        <div className="mt-8">
          <Link href="/security" className="text-sm font-medium underline-offset-4 hover:underline">
            Как устроен контур безопасности →
          </Link>
        </div>
      </div>
    </section>
  );
}
