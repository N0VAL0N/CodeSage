"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

import {
  getServerThemeSnapshot,
  getThemeSnapshot,
  setTheme,
  subscribeTheme,
} from "@/lib/client/theme";
import { cn } from "@/lib/utils";

interface ThemeToggleProps {
  /** `alt` — палитра дополнительного лендинга (`lp-*`), `default` — токены приложения. */
  variant?: "default" | "alt";
  className?: string;
}

/**
 * Переключатель светлой и тёмной темы для лендинга и шапок.
 *
 * Тема одна на весь сайт (`codesage:theme` в localStorage, класс `dark` на
 * `<html>`): выбранная на лендинге схема остаётся и в приложении. Сервер отдаёт
 * светлую, поэтому при гидратации разметка совпадает, а `ThemeBoot` применяет
 * сохранённую тему сразу после монтирования.
 */
export function ThemeToggle({ variant = "default", className }: ThemeToggleProps) {
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);
  const next = theme === "dark" ? "light" : "dark";
  const label = theme === "dark" ? "Включить светлую тему" : "Включить тёмную тему";
  const Icon = theme === "dark" ? Sun : Moon;

  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      aria-label={label}
      title={label}
      aria-pressed={theme === "dark"}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition-colors",
        variant === "alt"
          ? "border-lp-line text-lp-muted hover:border-lp-brand/60 hover:text-lp-fg"
          : "border-border/60 text-muted-foreground hover:text-foreground",
        className,
      )}
    >
      <Icon aria-hidden className="size-4" />
      <span className="hidden lg:inline">{theme === "dark" ? "Светлая" : "Тёмная"}</span>
    </button>
  );
}
