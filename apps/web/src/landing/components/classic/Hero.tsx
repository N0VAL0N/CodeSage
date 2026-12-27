import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const proofPoints = [
  { label: "Стек", value: "JS / TS · React · Vue" },
  { label: "Строгость", value: "3 уровня наставника" },
  { label: "Приватность", value: "Секреты не покидают устройство" },
];

export function Hero() {
  return (
    <section className="border-b border-border/60">
      <div className="mx-auto w-full max-w-6xl px-6 py-20 sm:py-28">
        <p className="text-sm font-medium text-muted-foreground">
          CodeSage · AI-наставник для разработчиков
        </p>
        <h1 className="mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
          Наставник, который не пишет код за тебя
        </h1>
        <p className="mt-6 max-w-2xl text-lg leading-8 text-muted-foreground">
          Нейросети пишут всё больше кода, а читать его умеет всё меньше людей. CodeSage учит
          читать, проверять и вести этот код: наводящие вопросы вместо готовых ответов — чтобы в
          проде оказался код, который ты понимаешь.
        </p>
        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <Link href="/home" className={cn(buttonVariants({ size: "lg" }), "h-11 px-6")}>
            Бесплатный аудит проекта
          </Link>
          <Link
            href="/business"
            className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 px-6")}
          >
            Для компаний
          </Link>
        </div>
        <dl className="mt-14 grid gap-6 border-t border-border/60 pt-8 sm:grid-cols-3">
          {proofPoints.map((point) => (
            <div key={point.label}>
              <dt className="text-sm text-muted-foreground">{point.label}</dt>
              <dd className="mt-1 font-medium">{point.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
