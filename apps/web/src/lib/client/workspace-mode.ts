/**
 * Режим воркспейса: полный (три панели) или минималистичный (панель задачи).
 *
 * Как и тема/раскладка — внешний стор: сервер отдаёт полный режим, клиент
 * подхватывает сохранённый выбор после гидратации без скачка разметки.
 */

export type WorkspaceMode = "full" | "minimal";

export const WORKSPACE_MODE_STORAGE_KEY = "workspace-mode";

const listeners = new Set<() => void>();

let cached: WorkspaceMode | undefined;

export function parseWorkspaceMode(raw: string | null | undefined): WorkspaceMode {
  return raw === "minimal" ? "minimal" : "full";
}

export function getWorkspaceModeSnapshot(): WorkspaceMode {
  if (typeof window === "undefined") return "full";
  if (cached) return cached;

  try {
    cached = parseWorkspaceMode(window.localStorage.getItem(WORKSPACE_MODE_STORAGE_KEY));
  } catch {
    cached = "full";
  }

  return cached;
}

export function getServerWorkspaceModeSnapshot(): WorkspaceMode {
  return "full";
}

export function subscribeWorkspaceMode(listener: () => void): () => void {
  listeners.add(listener);

  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== WORKSPACE_MODE_STORAGE_KEY) return;
    cached = undefined;
    listener();
  };

  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function saveWorkspaceMode(mode: WorkspaceMode): void {
  cached = mode;

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(WORKSPACE_MODE_STORAGE_KEY, mode);
    } catch {
      // Приватный режим: режим проживёт до перезагрузки.
    }
  }

  for (const listener of listeners) listener();
}
