import { Features } from "@/landing/components/classic/Features";
import { Hero } from "@/landing/components/classic/Hero";
import { PricingTeaser } from "@/landing/components/classic/PricingTeaser";
import { ProblemSolution } from "@/landing/components/classic/ProblemSolution";
import { SecurityTeaser } from "@/landing/components/classic/SecurityTeaser";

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
