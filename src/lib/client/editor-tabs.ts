/**
 * Вкладки редактора: какие файлы открыты и в каком порядке.
 *
 * Список переживает перезагрузку (localStorage), но активный файл остаётся
 * делом воркспейса. Пути, которых больше нет в песочнице, отфильтровываются
 * при отображении, поэтому чужие проекты не тащат мусор вкладок.
 */

export const EDITOR_TABS_STORAGE_KEY = 'codesage:editor-tabs:v1';
export const MAX_OPEN_TABS = 12;

export function normalizeTabPaths(paths: unknown): string[] {
  if (!Array.isArray(paths)) return [];

  const seen = new Set<string>();
  const result: string[] = [];

  for (const value of paths) {
    if (typeof value !== 'string') continue;
    const path = value.trim().replace(/^\/+/, '');
    if (!path || seen.has(path)) continue;
    seen.add(path);
    result.push(path);
  }

  return result.slice(-MAX_OPEN_TABS);
}

export function openTabPath(paths: readonly string[], path: string): string[] {
  const clean = path.trim().replace(/^\/+/, '');
  if (!clean) return normalizeTabPaths(paths);

  return normalizeTabPaths([...paths.filter((item) => item !== clean), clean]);
}

export function closeTabPath(paths: readonly string[], path: string): string[] {
  return normalizeTabPaths(paths.filter((item) => item !== path));
}

export function parseTabPaths(raw: string | null | undefined): string[] {
  if (!raw) return [];

  try {
    return normalizeTabPaths(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

const listeners = new Set<() => void>();
let cached: string[] | undefined;

function readStorage(): string[] {
  if (typeof window === 'undefined') return [];

  try {
    return parseTabPaths(window.localStorage.getItem(EDITOR_TABS_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function getEditorTabsSnapshot(): string[] {
  if (typeof window === 'undefined') return [];
  cached ??= readStorage();
  return cached;
}

export function getServerEditorTabsSnapshot(): string[] {
  return [];
}

export function subscribeEditorTabs(listener: () => void): () => void {
  listeners.add(listener);

  if (typeof window === 'undefined') {
    return () => {
      listeners.delete(listener);
    };
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== EDITOR_TABS_STORAGE_KEY) return;
    cached = undefined;
    listener();
  };

  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function writeTabs(tabs: string[]): string[] {
  cached = tabs;

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(EDITOR_TABS_STORAGE_KEY, JSON.stringify(tabs));
    } catch {
      // Приватный режим: вкладки проживут до перезагрузки.
    }
  }

  for (const listener of listeners) listener();
  return tabs;
}

export function openEditorTab(path: string): string[] {
  return writeTabs(openTabPath(getEditorTabsSnapshot(), path));
}

export function closeEditorTab(path: string): string[] {
  return writeTabs(closeTabPath(getEditorTabsSnapshot(), path));
}

export function clearEditorTabs(): string[] {
  return writeTabs([]);
}
