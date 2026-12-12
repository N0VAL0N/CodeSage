/**
 * Тема интерфейса: тёмная или светлая.
 *
 * Класс `dark` уже описан в `globals.css`, поэтому переключение — это один
 * класс на `<html>` плюс запись в localStorage. Стор внешний: настройки
 * подписаны через `useSyncExternalStore`, а `ThemeBoot` применяет сохранённую
 * тему при монтировании (сервер отдаёт светлую — разметка гидратируется
 * одинаково).
 */

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "codesage:theme";

const listeners = new Set<() => void>();

let cached: Theme | undefined;

function parseTheme(raw: string | null): Theme {
  return raw === "dark" ? "dark" : "light";
}

export function getThemeSnapshot(): Theme {
  if (typeof window === "undefined") return "light";
  if (cached) return cached;

  try {
    cached = parseTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    cached = "light";
  }

  return cached;
}

export function getServerThemeSnapshot(): Theme {
  return "light";
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
    cached = undefined;
    listener();
  };

  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Применяет тему к документу. Идемпотентно: лишний класс не появляется. */
export function applyTheme(theme: Theme): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", theme === "dark");
}

export function setTheme(theme: Theme): void {
  cached = theme;

  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Приватный режим: тема проживёт до перезагрузки.
  }

  applyTheme(theme);
  for (const listener of listeners) listener();
}
