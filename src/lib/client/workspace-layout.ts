/**
 * Раскладка воркспейса: ширины боковых панелей в пикселях.
 *
 * Хранится как внешний стор (`useSyncExternalStore`): на сервере отдаём
 * дефолт, на клиенте — сохранённое значение из localStorage. Так первый рендер
 * совпадает, а раскладка не «прыгает» после гидратации отдельным setState.
 */

export interface WorkspaceLayout {
  left: number;
  right: number;
}

export type PaneSide = keyof WorkspaceLayout;

/** Пределы: уже — обрезанные подписи, шире — пустое место вместо кода. */
export const PANE_LIMITS: Record<PaneSide, { min: number; max: number }> = {
  left: { min: 224, max: 420 },
  right: { min: 320, max: 640 },
};

export const DEFAULT_LAYOUT: WorkspaceLayout = { left: 288, right: 400 };

const LAYOUT_KEY = "codesage:workspace-layout";

/** Ширина одной панели: NaN, отрицательные и гигантские значения приводятся к норме. */
export function clampPaneWidth(side: PaneSide, width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_LAYOUT[side];

  const { min, max } = PANE_LIMITS[side];
  return Math.min(max, Math.max(min, Math.round(width)));
}

/** Терпимый разбор: любое поле может отсутствовать или быть мусором. */
export function clampLayout(input: { left?: unknown; right?: unknown } | null | undefined): WorkspaceLayout {
  const width = (side: PaneSide): number => {
    const raw = input?.[side];
    return typeof raw === "number" ? clampPaneWidth(side, raw) : DEFAULT_LAYOUT[side];
  };

  return { left: width("left"), right: width("right") };
}

export function parseLayout(raw: string | null | undefined): WorkspaceLayout {
  if (!raw) return DEFAULT_LAYOUT;

  try {
    return clampLayout(JSON.parse(raw) as { left?: unknown; right?: unknown });
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function serializeLayout(layout: WorkspaceLayout): string {
  return JSON.stringify(clampLayout(layout));
}

const listeners = new Set<() => void>();

/** undefined — значение ещё не читали из localStorage. */
let cached: WorkspaceLayout | undefined;

function readStorage(): WorkspaceLayout {
  if (typeof window === "undefined") return DEFAULT_LAYOUT;

  try {
    return parseLayout(window.localStorage.getItem(LAYOUT_KEY));
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function getLayoutSnapshot(): WorkspaceLayout {
  cached ??= readStorage();
  return cached;
}

export function getServerLayoutSnapshot(): WorkspaceLayout {
  return DEFAULT_LAYOUT;
}

export function subscribeLayout(listener: () => void): () => void {
  listeners.add(listener);

  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }

  // Раскладка одной вкладки не должна перетирать раскладку другой.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== LAYOUT_KEY) return;
    cached = undefined;
    listener();
  };

  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Новое значение отдаём сразу (им же пользуется pointermove при ресайзе). */
export function setPaneWidth(side: PaneSide, width: number): WorkspaceLayout {
  const current = getLayoutSnapshot();
  const next: WorkspaceLayout = { ...current, [side]: clampPaneWidth(side, width) };

  if (next.left === current.left && next.right === current.right) return current;

  cached = next;

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LAYOUT_KEY, serializeLayout(next));
    } catch {
      // Приватный режим: раскладка проживёт до перезагрузки.
    }
  }

  for (const listener of listeners) listener();
  return next;
}

export function resetLayout(): WorkspaceLayout {
  cached = DEFAULT_LAYOUT;

  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(LAYOUT_KEY);
    } catch {
      // см. выше
    }
  }

  for (const listener of listeners) listener();
  return DEFAULT_LAYOUT;
}
