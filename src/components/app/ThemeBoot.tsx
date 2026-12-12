"use client";

import { useEffect } from "react";

import { applyTheme, getThemeSnapshot, subscribeTheme } from "@/lib/client/theme";

/**
 * Подхватывает сохранённую тему после гидратации и следит за сменой темы в
 * другой вкладке. Рендера нет: компонент только трогает класс на `<html>`.
 */
export function ThemeBoot() {
  useEffect(() => {
    const sync = () => applyTheme(getThemeSnapshot());
    sync();
    return subscribeTheme(sync);
  }, []);

  return null;
}
