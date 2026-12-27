import ComparisonTable from "@/landing/components/v2/ComparisonTable";
import Cta from "@/landing/components/v2/Cta";
import Faq from "@/landing/components/v2/Faq";
import Hero from "@/landing/components/v2/Hero";
import PricingCards from "@/landing/components/v2/PricingCards";
import Section from "@/landing/components/v2/Section";
import { priceFaq } from "@/landing/content";

export const metadata = {
  title: "Цены",
};

export default function LandingV2Pricing() {
  return (
    <>
      <Hero
        eyebrow="Цены"
        title="Недельные квоты токенов: Standard 690 ₽, Pro 1990 ₽, Team 6990 ₽"
        lead="Standard даёт 2M новых токенов в неделю, Pro — 8M, Team — 30M на команду из 5 человек. Free остаётся бесплатным без карты и без срока."
        primary={["Начать бесплатно", "/register"]}
        img="/images/pricing-crystals.png"
        alt="Четыре тарифа CodeSage"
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
