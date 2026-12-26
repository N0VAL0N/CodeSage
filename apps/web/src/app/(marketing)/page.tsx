import { Features } from "@/components/marketing/Features";
import { Hero } from "@/components/marketing/Hero";
import { PricingTeaser } from "@/components/marketing/PricingTeaser";
import { ProblemSolution } from "@/components/marketing/ProblemSolution";
import { SecurityTeaser } from "@/components/marketing/SecurityTeaser";

export default function HomePage() {
  return (
    <>
      <Hero />
      <ProblemSolution />
      <Features />
      <SecurityTeaser />
      <PricingTeaser />
    </>
  );
}
