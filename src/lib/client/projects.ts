import type { ProjectSession } from "@/lib/client/session-storage";
import { clearProjectWorkspace } from "@/lib/ide/persistence";

/**
 * Список проектов на устройстве.
 *
 * Сессия воркспейса (`codesage:project-session`) — это «открытый сейчас»
 * проект; здесь — метаданные всех недавних проектов, чтобы главный экран мог
 * показать список, а `/project` — вернуть нужный. Скелет каждого проекта
 * лежит отдельным ключом: раздувать один JSON до мегабайта нельзя, у
 * localStorage общая квота на домен.
 *
 * Хранилище — тот же паттерн, что у прогресса и контура: снимок для
 * `useSyncExternalStore`, стабильная ссылка и подписка на изменения из других
 * вкладок.
 */

export const PROJECTS_STORAGE_KEY = "codesage:projects:v1";
/** Метаданные сессии проекта (скелет, маски, политика) — отдельно от файлов. */
export const PROJECT_META_PREFIX = "codesage:project-meta:";
/**
 * Старые метаданные лежали под `codesage:project:<id>`, но этот префикс теперь
 * занят снимком файлов проекта (`src/lib/ide/persistence.ts`). Читаем старый
 * ключ и переносим запись при первом обращении.
 */
export const LEGACY_PROJECT_META_PREFIX = "codesage:project:";
/** Больше не держим: старые скелеты съедают квоту, а открывают их редко. */
export const MAX_PROJECTS = 8;

export interface ProjectRecord {
  sessionId: string;
  name: string;
  files: number;
  estimatedTokens: number;
  totalBytes: number;
  createdAt: number;
  /** Когда проект последний раз открывали: по нему сортируется список. */
  openedAt: number;
}

interface StoredProjects {
  version: 1;
  items: ProjectRecord[];
}

const EMPTY: ProjectRecord[] = [];

let cachedRaw: string | null | undefined;
let cachedItems: ProjectRecord[] = EMPTY;
const listeners = new Set<() => void>();

function emitChange(): void {
  for (const listener of listeners) listener();
}

function toRecord(parsed: Partial<ProjectRecord>): ProjectRecord | null {
  if (typeof parsed.sessionId !== "string" || parsed.sessionId.length === 0) return null;

  return {
    sessionId: parsed.sessionId,
    name: typeof parsed.name === "string" && parsed.name.trim().length > 0 ? parsed.name : "Без названия",
    files: typeof parsed.files === "number" && parsed.files > 0 ? parsed.files : 0,
    estimatedTokens:
      typeof parsed.estimatedTokens === "number" && parsed.estimatedTokens > 0
        ? parsed.estimatedTokens
        : 0,
    totalBytes: typeof parsed.totalBytes === "number" && parsed.totalBytes > 0 ? parsed.totalBytes : 0,
    createdAt: typeof parsed.createdAt === "number" && parsed.createdAt > 0 ? parsed.createdAt : 0,
    openedAt: typeof parsed.openedAt === "number" && parsed.openedAt > 0 ? parsed.openedAt : 0,
  };
}

function parseItems(raw: string | null): ProjectRecord[] {
  if (!raw) return EMPTY;

  try {
    const parsed = JSON.parse(raw) as Partial<StoredProjects>;
    if (!Array.isArray(parsed.items)) return EMPTY;

    const items = parsed.items
      .map((item) => toRecord(item as Partial<ProjectRecord>))
      .filter((item): item is ProjectRecord => item !== null);

    return items.length > 0 ? items : EMPTY;
  } catch {
    return EMPTY;
  }
}

export function getProjectsSnapshot(): ProjectRecord[] {
  if (typeof window === "undefined") return EMPTY;

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(PROJECTS_STORAGE_KEY);
  } catch {
    // Приватный режим: список проживёт до перезагрузки.
    return cachedItems;
  }

  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedItems = parseItems(raw);
  }

  return cachedItems;
}

export function getServerProjectsSnapshot(): ProjectRecord[] {
  return EMPTY;
}

export function subscribeProjects(listener: () => void): () => void {
  listeners.add(listener);

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== PROJECTS_STORAGE_KEY) return;
    cachedRaw = undefined;
    listener();
  };

  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function persist(items: ProjectRecord[]): ProjectRecord[] {
  if (typeof window === "undefined") return items;

  const payload: StoredProjects = { version: 1, items };
  const raw = JSON.stringify(payload);

  try {
    window.localStorage.setItem(PROJECTS_STORAGE_KEY, raw);
  } catch {
    // Переполнение квоты: список останется в памяти до перезагрузки.
  }

  cachedRaw = raw;
  cachedItems = items.length > 0 ? items : EMPTY;
  emitChange();

  return cachedItems;
}

function metaKey(sessionId: string): string {
  return `${PROJECT_META_PREFIX}${sessionId}`;
}

function legacyMetaKey(sessionId: string): string {
  return `${LEGACY_PROJECT_META_PREFIX}${sessionId}`;
}

function parseSession(raw: string | null): ProjectSession | null {
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<ProjectSession>;
    if (!parsed || typeof parsed.skeletonText !== "string" || typeof parsed.sessionId !== "string") {
      return null;
    }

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
      ...(parsed.assignment ? { assignment: parsed.assignment } : {}),
    };
  } catch {
    return null;
  }
}

/** Старый ключ мог содержать и метаданные, и снимок файлов — трогаем только метаданные. */
function readLegacySession(sessionId: string): ProjectSession | null {
  try {
    const raw = window.localStorage.getItem(legacyMetaKey(sessionId));
    const session = parseSession(raw);
    if (!session) return null;

    window.localStorage.setItem(metaKey(sessionId), JSON.stringify(session));
    window.localStorage.removeItem(legacyMetaKey(sessionId));
    return session;
  } catch {
    return null;
  }
}

/** Скелет проекта для повторного открытия: тела файлов тут не хранятся. */
export function saveProjectSnapshot(session: ProjectSession): void {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(metaKey(session.sessionId), JSON.stringify(session));
    // Переносим старую запись, чтобы она не осталась под ключом файлов проекта.
    const legacy = parseSession(window.localStorage.getItem(legacyMetaKey(session.sessionId)));
    if (legacy) window.localStorage.removeItem(legacyMetaKey(session.sessionId));
  } catch {
    // Квота кончилась: проект останется активным, но в список не попадёт.
  }
}

export function loadProjectSnapshot(sessionId: string): ProjectSession | null {
  if (typeof window === "undefined") return null;

  try {
    const current = parseSession(window.localStorage.getItem(metaKey(sessionId)));
    if (current) return current;
    return readLegacySession(sessionId);
  } catch {
    return null;
  }
}

export function removeProjectSnapshot(sessionId: string): void {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.removeItem(metaKey(sessionId));
    window.localStorage.removeItem(legacyMetaKey(sessionId));
  } catch {
    // ignore
  }
  clearProjectWorkspace(sessionId);
}

/**
 * Регистрирует проект в списке: снимок скелета + запись метаданных.
 * Проекты сверх `MAX_PROJECTS` выбрасываются вместе со снимками — иначе
 * квота localStorage кончится на пятом импорте.
 */
export function saveProjectRecord(session: ProjectSession, now: number = Date.now()): ProjectRecord[] {
  saveProjectSnapshot(session);

  const record = toRecord({
    sessionId: session.sessionId,
    name: session.name,
    files: session.files,
    estimatedTokens: session.estimatedTokens,
    totalBytes: session.totalBytes,
    createdAt: session.createdAt || now,
    openedAt: now,
  });

  if (!record) return getProjectsSnapshot();

  const previous = getProjectsSnapshot();
  const next = [record, ...previous.filter((item) => item.sessionId !== record.sessionId)].slice(
    0,
    MAX_PROJECTS,
  );

  for (const dropped of previous) {
    if (!next.some((item) => item.sessionId === dropped.sessionId)) {
      removeProjectSnapshot(dropped.sessionId);
    }
  }

  return persist(next);
}

/** Отметка «открывали сейчас»: список на главной сортируется по ней. */
export function touchProject(sessionId: string, now: number = Date.now()): ProjectRecord[] {
  const items = getProjectsSnapshot();
  const target = items.find((item) => item.sessionId === sessionId);
  if (!target) return items;

  const next = [{ ...target, openedAt: now }, ...items.filter((item) => item.sessionId !== sessionId)];
  return persist(next);
}

export function removeProject(sessionId: string): ProjectRecord[] {
  removeProjectSnapshot(sessionId);
  return persist(getProjectsSnapshot().filter((item) => item.sessionId !== sessionId));
}

/** Полный сброс списка (настройки: «очистить проекты на устройстве»). */
export function clearProjects(): ProjectRecord[] {
  for (const item of getProjectsSnapshot()) removeProjectSnapshot(item.sessionId);
  return persist(EMPTY);
}
