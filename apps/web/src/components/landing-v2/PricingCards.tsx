import Link from "next/link";
import Icon from "./Icon";
import { tiers } from "@/lib/landing-v2/content";

export default function PricingCards() {
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {tiers.map((t) => (
        <div
          key={t.name}
          className={`card relative ${t.popular ? "border-lp-brand/60 shadow-[0_0_40px_rgba(47,129,247,.15)]" : ""}`}
        >
          {t.popular && (
            <span className="absolute top-5 right-5 rounded-full bg-lp-brand px-3 py-1 text-xs font-semibold">
              популярный
            </span>
          )}
          <p className="eyebrow">{t.name}</p>
          <p className="mt-3 text-4xl font-bold">
            {t.price}{" "}
            {t.unit && <span className="text-base font-normal text-lp-muted">{t.unit}</span>}
          </p>
          <p className="mt-2 text-sm text-lp-muted">{t.desc}</p>
          <ul className="mt-6 space-y-3 text-sm">
            {t.features.map((f) => (
              <li key={f} className="flex gap-3">
                <span className="text-lp-brand-glow">
                  <Icon name="check" className="h-4 w-4" />
                </span>
                {f}
              </li>
            ))}
          </ul>
          <Link
            href={t.cta[1]}
            className={`mt-8 block text-center ${t.popular ? "btn-primary" : "btn-ghost"}`}
          >
            {t.cta[0]}
          </Link>
        </div>
      ))}
    </div>
  );
}
