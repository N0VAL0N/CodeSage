/**
 * Текущий файл из песочницы — то, что видит студент и о чём спрашивает.
 *
 * Храним в памяти вкладки (как и исходники проекта): тела функций не оседают
 * в localStorage. Наставник читает этот снимок и отправляет код в
 * динамической части промпта, чтобы уровень подсказки опирался на реальный код.
 */

export interface ActiveCode {
  path: string;
  content: string;
}

let active: ActiveCode | null = null;

export function setActiveCode(next: ActiveCode | null): void {
  if (active?.path === next?.path && active?.content === next?.content) return;
  active = next;
}

export function getActiveCode(): ActiveCode | null {
  return active;
}
