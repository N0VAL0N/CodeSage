import type { MaskResult } from "@/lib/core/types";
import type { ProjectEnvelope } from "@/types/api";

/** Результат анализа, который живёт на клиенте: серверная сессия в памяти процесса. */
export interface ProjectSession {
  sessionId: string;
  name: string;
  skeletonText: string;
  masks: MaskResult[];
  estimatedTokens: number;
  files: number;
  totalBytes: number;
  policyMd?: string;
  createdAt: number;
  /**
   * Сессия открыта из задания класса: дальше агент работает в режиме задания,
   * а в воркспейсе появляется кнопка «Сдать».
   */
  assignment?: AssignmentSession;
}

export interface AssignmentSession {
  id: string;
  title: string;
  className: string;
  description?: string | null;
  allowCreateFiles: boolean;
  allowMultipleSubmissions: boolean;
  /** Принятая работа и запрет повторной сдачи. */
  locked: boolean;
  allowedPaths: string[];
}

function parseAssignment(value: unknown): AssignmentSession | undefined {
  if (typeof value !== "object" || value === null) return undefined;

  const raw = value as Partial<AssignmentSession>;
  if (typeof raw.id !== "string" || raw.id.length === 0) return undefined;

  return {
    id: raw.id,
    title: typeof raw.title === "string" && raw.title.length > 0 ? raw.title : "Задание",
    className: typeof raw.className === "string" ? raw.className : "Класс",
    description: typeof raw.description === "string" ? raw.description : null,
    allowCreateFiles: raw.allowCreateFiles === true,
    allowMultipleSubmissions: raw.allowMultipleSubmissions === true,
    locked: raw.locked === true,
    allowedPaths: Array.isArray(raw.allowedPaths)
      ? raw.allowedPaths.filter((path): path is string => typeof path === "string")
      : [],
  };
}

const STORAGE_KEY = "codesage:project-session";

let cachedRaw: string | null | undefined;
let cachedSession: ProjectSession | null = null;
const listeners = new Set<() => void>();

function emitChange(): void {
  for (const listener of listeners) listener();
}

function parseSession(raw: string | null): ProjectSession | null {
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<ProjectSession>;
    if (!parsed.sessionId || typeof parsed.skeletonText !== "string") return null;

    const assignment = parseAssignment(parsed.assignment);

    return {
      sessionId: parsed.sessionId,
      name: parsed.name ?? "Без названия",
      skeletonText: parsed.skeletonText,
      masks: parsed.masks ?? [],
      estimatedTokens: parsed.estimatedTokens ?? 0,
      files: parsed.files ?? 0,
      totalBytes: parsed.totalBytes ?? 0,
      policyMd: parsed.policyMd,
      createdAt: parsed.createdAt ?? 0,
      ...(assignment ? { assignment } : {}),
    };
  } catch {
    return null;
  }
}

/** Снимок для useSyncExternalStore: стабильная ссылка, пока не изменился localStorage. */
export function getProjectSessionSnapshot(): ProjectSession | null {
  if (typeof window === "undefined") return null;

  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedSession = parseSession(raw);
  }

  return cachedSession;
}

export function getServerProjectSessionSnapshot(): ProjectSession | null {
  return null;
}

export function subscribeProjectSession(listener: () => void): () => void {
  listeners.add(listener);

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== STORAGE_KEY) return;
    cachedRaw = undefined;
    listener();
  };

  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function saveProjectSession(session: ProjectSession): void {
  if (typeof window === "undefined") return;

  try {
    const raw = JSON.stringify(session);
    window.localStorage.setItem(STORAGE_KEY, raw);
    cachedRaw = raw;
    cachedSession = session;
  } catch {
    // Переполнение localStorage не должно ломать работу: сессия остаётся в памяти React.
    cachedSession = session;
  }

  emitChange();
}

export function clearProjectSession(): void {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }

  cachedRaw = null;
  cachedSession = null;
  emitChange();
}

/**
 * Конверт, который клиент отправляет вместе с sessionId.
 * Сервер пересобирает из него cachePrefix, если сессия потерялась
 * (serverless-инстанс, рестарт dev-сервера) — кэш промпта при этом совпадает.
 */
export function readProjectEnvelope(): ProjectEnvelope | null {
  const session = getProjectSessionSnapshot();
  if (!session) return null;

  return { skeletonText: session.skeletonText, policyMd: session.policyMd };
}

export function countMaskedItems(masks: MaskResult[]): number {
  return masks.reduce((total, mask) => total + mask.items.length, 0);
}

export function countBlockedItems(masks: MaskResult[]): number {
  return masks.reduce((total, mask) => total + mask.blocked.length, 0);
}
