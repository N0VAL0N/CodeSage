/**
 * Исходники проекта, которые пользователь только что импортировал.
 *
 * Держим их в памяти вкладки, а не в localStorage: тела функций по политике
 * продукта не покидают устройство, но и не оседают в постоянном хранилище.
 * После перезагрузки страницы песочница честно скажет, что исходников нет.
 */

export interface ProjectSourceFile {
  path: string;
  content: string;
}

const sources = new Map<string, ProjectSourceFile[]>();
const listeners = new Set<() => void>();

/** Стабильная ссылка для useSyncExternalStore: пустой список не пересоздаём. */
const EMPTY: ProjectSourceFile[] = [];

function emitChange(): void {
  for (const listener of listeners) listener();
}

export function setProjectSource(sessionId: string, files: readonly ProjectSourceFile[]): void {
  sources.set(
    sessionId,
    files.map((file) => ({ path: file.path, content: file.content })),
  );
  emitChange();
}

/** Снимок для useSyncExternalStore: та же ссылка, пока исходники не менялись. */
export function getProjectSource(sessionId: string): ProjectSourceFile[] {
  return sources.get(sessionId) ?? EMPTY;
}

export function getServerProjectSource(): ProjectSourceFile[] {
  return EMPTY;
}

export function subscribeProjectSource(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearProjectSource(sessionId: string): void {
  if (sources.delete(sessionId)) emitChange();
}
