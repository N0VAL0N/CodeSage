import Card from "@/components/landing-v2/Card";
import Cta from "@/components/landing-v2/Cta";
import Faq from "@/components/landing-v2/Faq";
import Hero from "@/components/landing-v2/Hero";
import Reveal from "@/components/landing-v2/Reveal";
import Section from "@/components/landing-v2/Section";
import {
  bizBuyer,
  bizChecklist,
  bizFaq,
  bizHow,
  bizLegal,
  bizPolicy,
} from "@/lib/landing-v2/content";

export const metadata = {
  title: "Для компаний",
};

export default function LandingV2Business() {
  return (
    <>
      <Hero
        eyebrow="CodeSage для компаний"
        title="Разрешите нейросети — и докажите, что наружу уходит"
        lead="CodeSage — контролируемый контур работы с ИИ: маскирование секретов до отправки, подписанные переопределения и аудит-отчёт без единого запроса к модели."
        primary={["Запросить пилот", "/landing/business#cta"]}
        secondary={["Контур безопасности", "/landing/security"]}
        img="/images/business-suit.png"
        alt="Бизнес-контур безопасности"
      />

      <Section eyebrow="Покупает не мотивация, а ИБ-отдел">
        <div className="grid gap-6 md:grid-cols-3">
          {bizBuyer.map(([icon, t, d], i) => (
            <Reveal key={t} delay={i * 0.05}>
              <Card icon={icon} title={t} text={d} />
            </Reveal>
          ))}
        </div>
      </Section>

      <Section eyebrow="Готовая AI-политика из коробки">
        <div className="grid gap-6 md:grid-cols-2">
          {bizPolicy.map(([icon, t, d], i) => (
            <Reveal key={t} delay={i * 0.05}>
              <Card icon={icon} title={t} text={d} />
            </Reveal>
          ))}
        </div>
      </Section>

      <Section eyebrow="Как это работает">
        <div className="grid gap-6 md:grid-cols-3">
          {bizHow.map(([n, t, d], i) => (
            <Reveal key={n} delay={i * 0.05}>
              <Card title={`${n}. ${t}`} text={d} />
            </Reveal>
          ))}
        </div>
      </Section>

      <Section eyebrow="Юридический контур">
        <ul className="space-y-3 text-sm text-lp-muted">
          {bizLegal.map((x) => (
            <li key={x} className="flex gap-3">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-lp-brand-glow" />
              {x}
            </li>
          ))}
        </ul>
      </Section>

      <Section
        eyebrow="Что запросить у любого AI-вендора — включая нас"
        title="Этот список можно отдать в закупку как есть. На каждый пункт мы отвечаем в письменном виде до старта пилота, а не «на созвоне обсудим»."
      >
        <div className="space-y-3">
          {bizChecklist.map((c, i) => (
            <Reveal key={c} delay={i * 0.03}>
              <div className="flex gap-4 border-b border-lp-line/60 py-3 text-sm">
                <span className="pt-0.5 font-mono text-xs text-lp-brand-glow">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="text-lp-fg/90">{c}</span>
              </div>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section
        eyebrow="Вопросы, которые задаёт ИБ"
        title="Не нашли свой вопрос — напишите, добавим ответ в этот список."
      >
        <Faq items={bizFaq} />
      </Section>

      <Cta
        title="Пилот: 5 разработчиков, 2 недели"
        text="Пилот стартует вместе с первой версией продукта. Внутри — маскирование секретов, политика проекта и отчёт для ИБ-отдела. MVP в разработке: очередь пилота открыта."
        btn={["Хочу в пилот", "/landing/business#cta"]}
      />
    </>
  );
}
