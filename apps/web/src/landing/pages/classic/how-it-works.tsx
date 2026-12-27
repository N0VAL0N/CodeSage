import type { Metadata } from "next";
import Link from "next/link";
import { Check, Quote } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Как это работает",
  description:
    "Цикл задачи из шести шагов, три уровня строгости наставника, контекст-менеджер с кэш-префиксом и сертификат, который проверяет понимание, а не прохождение.",
};

const steps = [
  {
    title: "Загрузи проект",
    description:
      "zip, папка или репозиторий. Файлы сразу фильтруются по политике проекта, секреты маскируются на устройстве.",
  },
  {
    title: "Получи диагноз",
    description:
      "Детектор проходит по AST и находит дефекты без обращения к модели: дубли, N+1, гонки, утечки.",
  },
  {
    title: "Выбери дефект",
    description:
      "В работу идёт один реальный дефект из твоего кода, а не учебная задача про FizzBuzz.",
  },
  {
    title: "Спроси наставника",
    description:
      "Наставник отвечает вопросами и подсказками. Готового патча не будет — это принцип, а не ограничение тарифа.",
  },
  {
    title: "Исправь и проверь",
    description:
      "Правка в песочнице, запуск теста, следующая итерация. Цикл идёт, пока тест не станет зелёным.",
  },
  {
    title: "Зафиксируй понимание",
    description:
      "Объясни причину дефекта своими словами. Засчитывается понимание, а не совпадение с диффом.",
  },
];

const levels = [
  {
    name: "Сократический",
    tag: "по умолчанию",
    description: "Только вопросы. Ни одной строки решения.",
    sample: "«Как думаешь, что произойдёт с этим запросом внутри цикла?»",
  },
  {
    name: "Подсказки",
    tag: "когда застрял",
    description: "Направление и место, но не решение.",
    sample: "«Посмотри, где создаётся клиент. Сколько раз это происходит на один запрос?»",
  },
  {
    name: "Разбор",
    tag: "после попытки",
    description: "Решение по шагам — но только после твоей попытки.",
    sample: "«Здесь N+1: клиент запрашивается на каждой итерации. Нужен один запрос до цикла».",
  },
];

const contextItems = [
  {
    title: "Кэш-префикс",
    description:
      "Системный промпт, политика проекта и skeleton неизменны между итерациями — они попадают в кэш и стоят на порядок дешевле.",
  },
  {
    title: "Skeleton вместо тел",
    description:
      "Вместо трёх тысяч строк — полторы сотни строк структуры. Это и дешевле по токенам, и безопаснее по данным.",
  },
  {
    title: "Диффы вместо файлов",
    description:
      "На итерацию уходит только изменённый фрагмент. Файл целиком не пересылается ни разу.",
  },
  {
    title: "План в данных",
    description:
      "Состояние задачи хранится структурой, а не пересказом истории — модель не «теряет» шаги на длинной сессии.",
  },
];

const economics = [
  {
    part: "Кэш-префикс: промпт, политика, skeleton",
    tokens: "80 000",
    price: "$0,003 / 1M",
    cost: "$0,0002",
  },
  {
    part: "Новые входные токены",
    tokens: "20 000",
    price: "$0,15 / 1M",
    cost: "$0,0030",
  },
  {
    part: "Ответ наставника",
    tokens: "5 000",
    price: "$0,60 / 1M",
    cost: "$0,0030",
  },
];

const localChecks = [
  "Копипаста и дубли функций",
  "N+1 и запросы внутри циклов",
  "Гонки и небезопасная асинхронность",
  "Забытые await",
  "Таймеры и подписки без очистки",
  "O(n²) в горячем пути",
];

const certificateChecks = [
  {
    title: "Объяснение причины",
    description:
      "Не «я поправил строку 42», а «почему здесь возникала гонка». Без объяснения задача не закрывается.",
  },
  {
    title: "Перенос на новый контекст",
    description:
      "Даём похожую ситуацию в другом коде: понимание проверяется переносом, а не памятью.",
  },
  {
    title: "Защита от копирования",
    description:
      "Варианты задачи генерируются, готовое решение нельзя подсмотреть в общем доступе — списывать нечего.",
  },
];

export default function HowItWorksPage() {
  return (
    <>
      <section className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-6 py-20 sm:py-24">
          <p className="text-sm font-medium text-muted-foreground">Как это работает</p>
          <h1 className="mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Наставник не пишет код за тебя
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-muted-foreground">
            Шесть шагов от загрузки проекта до понимания дефекта. Дешёвая сессия, три уровня
            строгости и сертификат, который нельзя получить пересказом ответа.
          </p>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <Link href="/home" className={cn(buttonVariants({ size: "lg" }), "h-11 px-6")}>
              Начать бесплатно
            </Link>
            <Link
              href="/pricing"
              className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 px-6")}
            >
              Посмотреть тарифы
            </Link>
          </div>
        </div>
      </section>

      <section className="border-b border-border/60 bg-muted/30">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Цикл задачи
          </h2>
          <p className="mt-4 max-w-2xl text-muted-foreground">
            Один дефект за раз. Никаких «пройдено 40 уроков» — только закрытые задачи с проверкой.
          </p>
          <ol className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {steps.map((step, index) => (
              <li key={step.title} className="border-t border-border/60 pt-5">
                <p className="font-mono text-xs text-muted-foreground">
                  {String(index + 1).padStart(2, "0")}
                </p>
                <h3 className="mt-3 text-lg font-medium">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{step.description}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Три уровня строгости
          </h2>
          <p className="mt-4 max-w-2xl text-muted-foreground">
            Уровень меняется в один клик, но вернуться назад можно всегда: строгость — не наказание, а
            режим.
          </p>
          <div className="mt-10 grid gap-4 lg:grid-cols-3">
            {levels.map((level) => (
              <div
                key={level.name}
                className="flex flex-col rounded-2xl border border-border/60 p-6"
              >
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-medium">{level.name}</h3>
                  <span className="rounded-full border border-border/60 px-2 py-0.5 text-xs text-muted-foreground">
                    {level.tag}
                  </span>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{level.description}</p>
                <div className="mt-6 flex gap-3 rounded-xl bg-muted/50 p-4">
                  <Quote className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <p className="text-sm leading-6 text-muted-foreground">{level.sample}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-b border-border/60 bg-muted/30">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Контекст-менеджер: почему сессия стоит копейки
          </h2>
          <p className="mt-4 max-w-2xl text-muted-foreground">
            Дорогая сессия — это обычно не «умная модель», а плохо собранный контекст. Мы отправляем
            структуру и переиспользуем неизменную часть через кэш.
          </p>
          <div className="mt-10 grid gap-4 sm:grid-cols-2">
            {contextItems.map((item) => (
              <div key={item.title} className="rounded-2xl border border-border/60 bg-background p-6">
                <h3 className="font-medium">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.description}</p>
              </div>
            ))}
          </div>

          <div className="mt-12 overflow-x-auto rounded-2xl border border-border/60 bg-background">
            <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border/60 text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="p-4 font-medium">Компонент сессии</th>
                  <th className="p-4 font-medium">Токены</th>
                  <th className="p-4 font-medium">Цена за 1M</th>
                  <th className="p-4 font-medium">Стоимость</th>
                </tr>
              </thead>
              <tbody>
                {economics.map((row) => (
                  <tr key={row.part} className="border-b border-border/40">
                    <td className="p-4">{row.part}</td>
                    <td className="p-4 font-mono text-xs text-muted-foreground">{row.tokens}</td>
                    <td className="p-4 font-mono text-xs text-muted-foreground">{row.price}</td>
                    <td className="p-4 font-mono text-xs">{row.cost}</td>
                  </tr>
                ))}
                <tr>
                  <td className="p-4 font-medium">Итого за сессию</td>
                  <td className="p-4 font-mono text-xs text-muted-foreground">105 000</td>
                  <td className="p-4 text-xs text-muted-foreground">—</td>
                  <td className="p-4 font-mono text-xs font-medium">$0,0062</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-4 max-w-3xl text-sm text-muted-foreground">
            Цены — off-peak тарификация модели, в часы пик стоимость удваивается. В рублях сессия
            обходится примерно в 0,5–1 ₽: поэтому Standard стоит 690 ₽, а не «как у всех».
          </p>
        </div>
      </section>

      <section className="border-b border-border/60">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-6 py-20 lg:grid-cols-[1fr_1.2fr]">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
              Что находит детектор — без модели
            </h2>
            <p className="mt-4 text-muted-foreground">
              Первый проход по коду не требует LLM: правила и разбор AST дают дешёвый и
              воспроизводимый результат. Модель подключается позже — на этапе объяснения.
            </p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {localChecks.map((item) => (
              <li
                key={item}
                className="flex items-center gap-3 rounded-xl border border-border/60 px-4 py-3 text-sm"
              >
                <Check className="size-4 shrink-0 text-muted-foreground" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="border-b border-border/60 bg-muted/30">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Сертификат проверяет понимание, а не прохождение
          </h2>
          <p className="mt-4 max-w-2xl text-muted-foreground">
            «Прошёл 40 уроков» легко накрутить. Объяснить причину дефекта в новом контексте — нет.
          </p>
          <div className="mt-10 grid gap-4 lg:grid-cols-3">
            {certificateChecks.map((item) => (
              <div key={item.title} className="rounded-2xl border border-border/60 bg-background p-6">
                <h3 className="font-medium">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section>
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <div className="flex flex-col items-start justify-between gap-6 rounded-3xl border border-border/60 bg-muted/30 p-10 md:flex-row md:items-center">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
                Начни с одного дефекта
              </h2>
              <p className="mt-3 max-w-xl text-muted-foreground">
                Бесплатно: загрузка проекта, диагноз и первая сессия с наставником. Без карты.
              </p>
            </div>
            <Link href="/home" className={cn(buttonVariants({ size: "lg" }), "h-11 shrink-0 px-6")}>
              Открыть workspace
            </Link>
          </div>
        </div>
      </section>


    </>
  );
}



