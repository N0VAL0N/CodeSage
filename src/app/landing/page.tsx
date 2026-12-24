import Link from "next/link";

import Card from "@/components/landing-v2/Card";
import Cta from "@/components/landing-v2/Cta";
import Hero from "@/components/landing-v2/Hero";
import Icon from "@/components/landing-v2/Icon";
import Reveal from "@/components/landing-v2/Reveal";
import Section from "@/components/landing-v2/Section";
import { homeFeatures, homeProblem, homeStats, secFeatures } from "@/lib/landing-v2/content";

export const metadata = {
  title: "Наставник, который не пишет код за тебя",
};

export default function LandingV2Home() {
  return (
    <>
      <Hero
        eyebrow="CodeSage · AI-наставник для разработчиков"
        title="Наставник, который не пишет код за тебя"
        lead="Нейросети пишут всё больше кода, а читать его умеет всё меньше людей. CodeSage учит читать, проверять и вести этот код: наводящие вопросы вместо готовых ответов — чтобы в проде оказался код, который ты понимаешь."
        primary={["Бесплатный аудит проекта", "/register"]}
        secondary={["Для компаний", "/landing/business"]}
        img="/images/hero-mentor.png"
        alt="Наставник с голографической сферой данных"
        stats={homeStats}
      />

      <Section
        eyebrow="Проблема"
        title="Вайб-кодинг стал массовым. Понимание — нет."
        lead="Спрос на «понимание кода» и «безопасную работу с ИИ» существует — готового предложения нет."
      >
        <div className="grid gap-6 md:grid-cols-2">
          {homeProblem.map((p, i) => (
            <Reveal key={p.title} delay={i * 0.1}>
              <div className="card h-full">
                <p className="eyebrow">{p.label}</p>
                <h3 className="mt-3 font-semibold">{p.title}</h3>
                <ul className="mt-4 space-y-3 text-sm text-lp-muted">
                  {p.bullets.map((b) => (
                    <li key={b} className="flex gap-3">
                      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-lp-brand-glow" />
                      {b}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section
        eyebrow="Наставник, а не автодополнение"
        title="Мы не дописываем код за тебя. Мы доводим до момента, когда ты можешь объяснить каждую строку — свою и сгенерированную."
      >
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {homeFeatures.map(([icon, t, d], i) => (
            <Reveal key={t} delay={i * 0.05}>
              <Card icon={icon} title={t} text={d} />
            </Reveal>
          ))}
        </div>
      </Section>

      <Section
        eyebrow="Секреты не уходят в модель"
        title="Политика проекта в .md декларирует, что модели смотреть нельзя, и входит в кэш-префикс. Маскировка детерминированная: мы знаем структуру кода, а не угадываем по строкам."
      >
        <div className="grid gap-6 md:grid-cols-2">
          {secFeatures.map(([icon, t, d], i) => (
            <Reveal key={t} delay={i * 0.05}>
              <Card icon={icon} title={t} text={d} />
            </Reveal>
          ))}
        </div>
        <Link
          href="/landing/security"
          className="mt-8 inline-flex items-center gap-2 text-sm text-lp-brand-glow hover:text-lp-fg"
        >
          Как устроен контур безопасности <Icon name="check" className="h-4 w-4" />
        </Link>
      </Section>

      <Section
        eyebrow="Дешевле, чем один вечер с ментором"
        title="Сессия наставника обходится нам примерно в $0,006 — поэтому подписка стоит как два кофе, а не как курс."
      >
        <div className="grid gap-6 md:grid-cols-3">
          {[
            [
              "Free",
              "0 ₽",
              "Диагноз и первый опыт",
              [
                "Аудит собственного вайб-проекта",
                "3 задачи с наставником",
                "Отчёт по найденным дефектам",
              ],
              "Разобрать проект",
            ],
            [
              "Pro",
              "от 499 ₽",
              "Для тех, кто учится сам",
              [
                "20 сессий в месяц",
                "3 уровня строгости",
                "XP, уровни и стрики",
                "Сертификат со скрытыми тестами",
              ],
              "Начать учиться",
            ],
            [
              "Team",
              "по запросу",
              "Для ИБ и СТО",
              [
                "Маскер L1 на всю команду",
                "Политика проекта в .md",
                "Аудит-трейл и подпись переопределений",
                "Пилот на 5 разработчиков",
              ],
              "Запросить пилот",
            ],
          ].map(([name, price, sub, feats, btn], i) => (
            <Reveal key={name as string} delay={i * 0.08}>
              <div className="card h-full">
                <p className="text-sm text-lp-muted">{name as string}</p>
                <p className="mt-2 text-3xl font-bold">{price as string}</p>
                <p className="mt-1 text-sm text-lp-muted">{sub as string}</p>
                <ul className="mt-5 space-y-2 text-sm">
                  {(feats as string[]).map((f) => (
                    <li key={f} className="flex gap-3 text-lp-muted">
                      <span className="text-lp-brand-glow">
                        <Icon name="check" className="h-4 w-4" />
                      </span>
                      {f}
                    </li>
                  ))}
                </ul>
                <Link href="/landing/pricing" className="btn-ghost mt-6 w-full">
                  {btn as string}
                </Link>
              </div>
            </Reveal>
          ))}
        </div>
        <p className="mt-6 text-xs text-lp-muted">
          Оплата в рублях через СБП. Тарифов больше: образование, self-hosted, корпоративный контур.{" "}
          <Link href="/landing/pricing" className="text-lp-brand-glow underline">
            Другие тарифы
          </Link>
        </p>
      </Section>

      <Cta
        title="Начни с одного дефекта"
        text="Бесплатно: загрузка проекта, диагноз и первая сессия с наставником. Без карты."
        btn={["Открыть workspace", "/project"]}
      />
    </>
  );
}
