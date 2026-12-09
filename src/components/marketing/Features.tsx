import {
  BadgeCheck,
  Bug,
  ScanSearch,
  SlidersHorizontal,
  Sparkles,
  Trophy,
} from "lucide-react";

const features = [
  {
    icon: Sparkles,
    title: "Сократический режим",
    description:
      "Наставник задаёт наводящие вопросы и не выдаёт готовое решение: ты приходишь к ответу сам — и поэтому помнишь его через месяц.",
  },
  {
    icon: Bug,
    title: "Реальные дефекты",
    description:
      "N+1 запросы, утечки памяти, проблемы с кэшем, дубли кода — то, что AI генерирует чаще всего и объясняет реже всего.",
  },
  {
    icon: SlidersHorizontal,
    title: "3 уровня строгости",
    description:
      "От почти прямых подсказок до «думай сам». Строгость растёт вместе с твоим уровнем, а не выставляется в настройках один раз.",
  },
  {
    icon: ScanSearch,
    title: "Реабилитация вайб-проекта",
    description:
      "Загрузи свой сгенерированный проект и получи диагноз: что работает случайно, что упадёт под нагрузкой, где утечёт.",
  },
  {
    icon: Trophy,
    title: "Геймификация",
    description:
      "XP, уровни и стрики — не украшение, а несущая конструкция: без них сократический режим ощущается тормозом.",
  },
  {
    icon: BadgeCheck,
    title: "Сертификат с весом",
    description:
      "Не «прошёл курс», а «решил 50 задач уровня собеседования»: скрытые тесты и рандомизация условий — нагуглить не получится.",
  },
];

export function Features() {
  return (
    <section className="border-b border-border/60">
      <div className="mx-auto w-full max-w-6xl px-6 py-20">
        <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          Наставник, а не автодополнение
        </h2>
        <p className="mt-4 max-w-2xl text-muted-foreground">
          Мы не дописываем код за тебя. Мы доводим до момента, когда ты можешь объяснить каждую
          строку — свою и сгенерированную.
        </p>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => (
            <div
              key={feature.title}
              className="rounded-2xl border border-border/60 p-6 transition-colors hover:bg-muted/40"
            >
              <feature.icon className="size-5" aria-hidden />
              <p className="mt-4 font-medium">{feature.title}</p>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{feature.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
