"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { StyleSwitch } from "@/landing/components/chrome/StyleSwitch";
import { ThemeToggle } from "@/landing/components/chrome/ThemeToggle";

const links = [
  ["/landing", "Главная"],
  ["/landing/how-it-works", "Как это работает"],
  ["/landing/security", "Безопасность"],
  ["/landing/pricing", "Цены"],
  ["/landing/business", "Бизнесу"],
  ["/landing/universities", "ВУЗам"],
] as const;

/** Навигация дополнительного лендинга: все ссылки остаются внутри /landing. */
export default function Nav() {
  const path = usePathname();

  return (
    <header className="sticky top-0 z-50 border-b border-lp-line bg-lp-ink/80 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
        <Link href="/landing" className="flex items-center gap-2 font-bold">
          <span className="grid h-7 w-7 place-items-center rounded-md border border-lp-brand font-mono text-xs text-lp-brand-glow">
            K
          </span>
          CodeSage
        </Link>
        <nav className="hidden gap-6 text-sm text-lp-muted md:flex">
          {links.map(([href, label]) => (
            <Link
              key={href}
              href={href}
              className={
                path === href
                  ? "text-lp-fg underline decoration-lp-brand underline-offset-8"
                  : "hover:text-lp-fg"
              }
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2 sm:gap-3">
          <ThemeToggle variant="alt" />
          <StyleSwitch from="alt" />
          <Link
            href="/landing#cta"
            className="btn-primary hidden px-4 py-2 text-xs sm:inline-flex"
          >
            Бесплатный аудит
          </Link>
          <Link href="/login" className="btn-ghost px-4 py-2 text-xs">
            Войти
          </Link>
        </div>
      </div>
    </header>
  );
}
