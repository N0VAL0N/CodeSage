"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Palette } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { styleSwitchHref, type LandingStyle } from "@/lib/marketing/style-switch";
import { cn } from "@/lib/utils";

/**
 * Временная кнопка «Смена стиля» на обоих вариантах лендинга.
 * После разделения на контуры удалим вместе с style-switch.ts.
 */
export function StyleSwitch({ from }: { from: LandingStyle }) {
  const pathname = usePathname() || "/";
  const href = styleSwitchHref(pathname, from);
  const title =
    from === "classic"
      ? "Открыть альтернативный стиль лендинга"
      : "Вернуться к основному стилю лендинга";

  const content = (
    <>
      <Palette className="size-4" aria-hidden />
      <span className="hidden sm:inline">Смена стиля</span>
    </>
  );

  if (from === "alt") {
    return (
      <Link
        href={href}
        title={title}
        aria-label="Смена стиля"
        className="btn-ghost gap-2 px-3 py-2 text-xs"
      >
        {content}
      </Link>
    );
  }

  return (
    <Link
      href={href}
      title={title}
      aria-label="Смена стиля"
      className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "gap-1.5 px-2.5")}
    >
      {content}
    </Link>
  );
}
