import type { Metadata } from "next";

import LandingFooter from "@/components/landing-v2/Footer";
import LandingNav from "@/components/landing-v2/Nav";

export const metadata: Metadata = {
  title: {
    default: "CodeSage — AI-наставник для разработчиков",
    template: "%s · CodeSage",
  },
  description:
    "Наставник, который не пишет код за тебя: учит читать, проверять и вести код, который пишут нейросети.",
  // Дополнительный вариант лендинга: не конкурирует с основным в поиске.
  robots: { index: false, follow: true },
};

export default function LandingV2Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="landing-v2 flex min-h-screen flex-col bg-lp-ink font-sans text-lp-fg antialiased">
      <LandingNav />
      <main className="flex-1">{children}</main>
      <LandingFooter />
    </div>
  );
}
