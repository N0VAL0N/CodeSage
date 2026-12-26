"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Медиазапрос как внешний стор.
 *
 * На сервере и в первом рендере гидратации отдаём `false` (десктоп): так разметка
 * совпадает, а реальное значение приходит сразу после монтирования. Это честнее,
 * чем прятать мобильные ограничения из JS в CSS и оставлять редактор редактируемым
 * на телефоне.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return () => {};
      }

      const media = window.matchMedia(query);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    [query],
  );

  const getSnapshot = useCallback(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia(query).matches;
  }, [query]);

  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
