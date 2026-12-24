import ComparisonTable from "@/components/landing-v2/ComparisonTable";
import Cta from "@/components/landing-v2/Cta";
import Faq from "@/components/landing-v2/Faq";
import Hero from "@/components/landing-v2/Hero";
import PricingCards from "@/components/landing-v2/PricingCards";
import Section from "@/components/landing-v2/Section";
import { priceFaq } from "@/lib/landing-v2/content";

export const metadata = {
  title: "Цены",
};

export default function LandingV2Pricing() {
  return (
    <>
      <Hero
        eyebrow="Цены"
        title="499 ₽ в месяц за сессии, а не за «доступ к AI»"
        lead="Цена держится, потому что сессия обходится нам примерно в 0,5–1 ₽. Free остаётся бесплатным без карты и без срока."
        primary={["Начать бесплатно", "/register"]}
        img="/images/pricing-crystals.png"
        alt="Три кристалла тарифов"
      />

      <Section>
        <PricingCards />
      </Section>

      <Section eyebrow="Что входит в тариф">
        <ComparisonTable />
      </Section>

      <Section
        eyebrow="Вопросы про оплату"
        title="Если нужна смета или договор под закупку — напиши, пришлём в тот же день."
      >
        <Faq items={priceFaq} />
      </Section>

      <Cta
        title="Сначала диагноз — потом решение"
        text="Загрузи проект и посмотри, что найдётся. Это бесплатно и не требует карты."
        btn={["Открыть workspace", "/project"]}
      />
    </>
  );
}
