import Card from "@/components/landing-v2/Card";
import Cta from "@/components/landing-v2/Cta";
import Faq from "@/components/landing-v2/Faq";
import Hero from "@/components/landing-v2/Hero";
import Reveal from "@/components/landing-v2/Reveal";
import Section from "@/components/landing-v2/Section";
import { eduFaq, eduFeatures, eduHow } from "@/lib/landing-v2/content";

export const metadata = {
  title: "ВУЗам и школам",
};

export default function LandingV2Universities() {
  return (
    <>
      <Hero
        eyebrow="ВУЗам и школам"
        title="Учебная IDE с наставником, который не даёт списать"
        lead="Классы, задания со скрытыми тестами, сократический режим и дашборд преподавателя. Студент приходит к ответу сам — а вы видите, как именно."
        primary={["Создать класс", "/register"]}
        secondary={["Как это работает", "/landing/how-it-works"]}
        img="/images/edu-classroom.png"
        alt="Преподаватель у голографической доски класса"
      />

      <Section eyebrow="Как устроен класс">
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {eduHow.map(([n, t, d], i) => (
            <Reveal key={n} delay={i * 0.05}>
              <Card title={`${n}. ${t}`} text={d} />
            </Reveal>
          ))}
        </div>
      </Section>

      <Section eyebrow="Что получает преподаватель">
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {eduFeatures.map(([icon, t, d], i) => (
            <Reveal key={t} delay={i * 0.05}>
              <Card icon={icon} title={t} text={d} />
            </Reveal>
          ))}
        </div>
      </Section>

      <Section eyebrow="Вопросы от методистов и ИТ-отдела">
        <Faq items={eduFaq} />
      </Section>

      <Cta
        title="Пилот на поток"
        text="Ключ вуза поднимает квоту и снимает списание токенов на заданиях. Начните с одной группы."
        btn={["Запросить ключ", "/landing/business#cta"]}
      />
    </>
  );
}
