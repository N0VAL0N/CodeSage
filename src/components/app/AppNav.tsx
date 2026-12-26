"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * Навигация рабочего раздела. Пункты — данные: активный определяется по
 * `match`, поэтому «Проекты» подсвечиваются и на `/project`, и на `/project/new`.
 */

interface NavItem {
  href: string;
  label: string;
  match?: string[];
  /** Начало новой группы: рисуем разделитель. */
  groupStart?: boolean;
}

const items: NavItem[] = [
  { href: "/home", label: "Главная" },
  { href: "/projects", label: "Проекты", match: ["/projects", "/project"] },
  { href: "/classes", label: "Классы" },
  { href: "/app", label: "Маршрут" },
  { href: "/tasks", label: "Задачи" },
  { href: "/support", label: "Поддержка", groupStart: true },
  { href: "/profile", label: "Профиль" },
  { href: "/settings", label: "Настройки" },
];

export function AppNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Разделы" className="mt-6 flex flex-col gap-1 text-sm">
      {items.map((item) => {
        const matches = item.match ?? [item.href];
        const active = matches.some(
          (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
        );

        return (
          <div key={item.href} className={item.groupStart ? "mt-2 border-t border-border/60 pt-2" : undefined}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "block rounded-lg px-3 py-2 transition-colors",
                active
                  ? "bg-muted font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </Link>
          </div>
        );
      })}
    </nav>
  );
}

