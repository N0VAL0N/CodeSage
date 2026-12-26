"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** Пункты верхнего меню: подсветка активного — часть навигации, а не украшение. */
export const headerNavItems = [
  { href: "/how-it-works", label: "Как это работает" },
  { href: "/security", label: "Безопасность" },
  { href: "/pricing", label: "Цены" },
  { href: "/business", label: "Бизнесу" },
] as const;

export function HeaderNav() {
  const pathname = usePathname();

  return (
    <nav className="hidden items-center gap-6 text-sm md:flex">
      {headerNavItems.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "transition-colors hover:text-foreground",
              active
                ? "font-medium text-foreground underline decoration-foreground/40 decoration-2 underline-offset-8"
                : "text-muted-foreground",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
