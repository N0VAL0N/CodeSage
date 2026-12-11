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
const listeners = new Set<() => void>();

function emitChange(): void {
  for (const listener of listeners) listener();
}

export function setActiveCode(next: ActiveCode | null): void {
  if (active?.path === next?.path && active?.content === next?.content) return;
  active = next;
  emitChange();
}

export function getActiveCode(): ActiveCode | null {
  return active;
}

export function getServerActiveCode(): null {
  return null;
}

export function subscribeActiveCode(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
