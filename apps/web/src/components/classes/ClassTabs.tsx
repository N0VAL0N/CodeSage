"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

/** Навигация внутри класса: обзор всегда, остальные вкладки — по роли. */
export function ClassTabs({ classId, isTeacher }: { classId: string; isTeacher: boolean }) {
  const pathname = usePathname();
  const base = `/classes/${classId}`;
  const tabs = [
    { href: base, label: "Обзор" },
    { href: `${base}/assignments`, label: "Задания" },
    ...(isTeacher
      ? [
          { href: `${base}/dashboard`, label: "Дашборд" },
          { href: `${base}/keys`, label: "Ключи" },
          { href: `${base}/reports`, label: "Отчёты" },
          { href: `${base}/assignments/new`, label: "Новое задание" },
        ]
      : []),
  ];

  return (
    <nav aria-label="Разделы класса" className="flex flex-wrap gap-1 rounded-xl border border-border/60 p-1">
      {tabs.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs transition-colors",
              active
                ? "bg-foreground font-medium text-background"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
