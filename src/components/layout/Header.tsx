import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const navItems = [
  { href: "/how-it-works", label: "Как это работает" },
  { href: "/security", label: "Безопасность" },
  { href: "/pricing", label: "Цены" },
  { href: "/business", label: "Бизнесу" },
];

export function Header() {
  return (
    <header className="sticky top-0 z-50 border-b border-border/60 bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-6 px-6">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          CodeSage
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="transition-colors hover:text-foreground"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <Link href="/app" className={cn(buttonVariants({ size: "sm" }), "px-3")}>
          Бесплатный аудит
        </Link>
      </div>
    </header>
  );
}
