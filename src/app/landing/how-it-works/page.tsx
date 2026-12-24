import Card from "@/components/landing-v2/Card";
import Cta from "@/components/landing-v2/Cta";
import FlowTabs from "@/components/landing-v2/FlowTabs";
import Hero from "@/components/landing-v2/Hero";
import Icon from "@/components/landing-v2/Icon";
import Reveal from "@/components/landing-v2/Reveal";
import Section from "@/components/landing-v2/Section";
import { certCards, contextCards, cycle, detector, strictness, tokenTable } from "@/lib/landing-v2/content";

export const metadata = {
  title: "Как это работает",
};

export default function LandingV2HowItWorks() {
  return (
    <>
      <Hero
        eyebrow="Как это работает"
        title="Наставник не пишет код за тебя"
        lead="Шесть шагов от загрузки проекта до понимания дефекта. Дешёвая сессия, три уровня строгости и сертификат, который нельзя получить пересказом ответа."
        primary={["Начать бесплатно", "/register"]}
        secondary={["Посмотреть тарифы", "/landing/pricing"]}
        img="/images/mentor-steps.png"
        alt="Наставник и ступени понимания"
      />

      <Section
        eyebrow="Два потока"
        title="Разработчик или наставник — выбирай контур"
        lead="Один продукт, два режима: автономный агент правит код инструментами, наставник ведёт вопросами."
      >
        <FlowTabs />
      </Section>

      <Section
        eyebrow="Цикл задачи"
        title="Один дефект за раз. Никаких «пройдено 40 уроков» — только закрытые задачи с проверкой."
      >
        <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">
          {cycle.map(([n, t, d], i) => (
            <Reveal key={n} delay={i * 0.04}>
              <div className="border-t border-lp-line pt-4">
                <p className="font-mono text-xs text-lp-brand-glow">{n}</p>
                <h3 className="mt-2 font-semibold">{t}</h3>
                <p className="mt-1 text-sm text-lp-muted">{d}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section
        eyebrow="Три уровня строгости"
        title="Уровень меняется в один клик, но вернуться назад можно всегда: строгость — не наказание, а режим."
      >
        <div className="space-y-6">
          {strictness.map((s, i) => (
            <Reveal key={s.name} delay={i * 0.05}>
              <div className="card">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">{s.name}</h3>
                  <span className="rounded-full border border-lp-line px-3 py-1 text-xs text-lp-muted">
                    {s.badge}
                  </span>
                </div>
                <p className="mt-2 text-sm text-lp-muted">{s.text}</p>
                <p className="mt-4 rounded-lg bg-lp-ink/60 px-4 py-3 text-sm text-lp-muted">
                  ❝ {s.quote}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section
        eyebrow="Контекст-менеджер"
        title="Дорогая сессия — это обычно не «умная модель», а плохо собранный контекст. Мы отправляем структуру и переиспользуем неизменную часть через кэш."
      >
        <div className="grid gap-6 md:grid-cols-2">
          {contextCards.map(([t, d], i) => (
            <Reveal key={t} delay={i * 0.05}>
              <Card title={t} text={d} />
            </Reveal>
          ))}
        </div>
        <div className="mt-10 overflow-x-auto rounded-2xl border border-lp-line">
          <table>
            <thead>
              <tr>
                {tokenTable.head.map((h: string) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tokenTable.rows.map((r: string[]) => (
                <tr key={r[0]}>
                  {r.map((c: string, j: number) => (
                    <td key={j} className={j === 0 ? "" : "text-lp-muted"}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-xs text-lp-muted">
          Цены — off-peak тарификация модели, в часы пик стоимость удваивается. В рублях сессия
          обходится примерно в 0,5–1 ₽: поэтому Standard стоит 690 ₽, а не «как у всех».
        </p>
      </Section>

      <Section
        eyebrow="Что находит детектор — без модели"
        title="Первый проход по коду не требует LLM: правила и разбор AST дают дешёвый и воспроизводимый результат. Модель подключается позже — на этапе объяснения."
      >
        <div className="grid gap-4 md:grid-cols-2">
          {detector.map((d, i) => (
            <Reveal key={d} delay={i * 0.03}>
              <div className="card flex items-center gap-3 py-4">
                <span className="text-lp-brand-glow">
                  <Icon name="check" className="h-4 w-4" />
                </span>
                {d}
              </div>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section
        eyebrow="Сертификат проверяет понимание, а не прохождение"
        title="«Прошёл 40 уроков» легко накрутить. Объяснить причину дефекта в новом контексте — нет."
      >
        <div className="grid gap-6 md:grid-cols-3">
          {certCards.map(([t, d], i) => (
            <Reveal key={t} delay={i * 0.05}>
              <Card title={t} text={d} />
            </Reveal>
          ))}
        </div>
      </Section>

      <Cta
        title="Начни с одного дефекта"
        text="Бесплатно: загрузка проекта, диагноз и первая сессия с наставником. Без карты."
        btn={["Открыть workspace", "/project"]}
      />
    </>
  );
}
