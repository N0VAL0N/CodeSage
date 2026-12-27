/**
 * Снимок песочницы в localStorage: перезагрузка страницы больше не стирает проект.
 *
 * Ключевое ограничение — квота (обычно 5 МБ на домен), поэтому снимок имеет
 * бюджет по символам и при переполнении выбрасывает самые крупные файлы,
 * а не падает молча.
 */

import { IGNORED_SEGMENTS, isGeneratedAssetPath } from '@/lib/core/paths';

export interface WorkspaceSnapshot {
  version: 1;
  savedAt: number;
  files: Record<string, string>;
}

export const WORKSPACE_STORAGE_KEY = 'codesage:workspace:v1';
/**
 * Файлы конкретного проекта: у каждого проекта свой ключ, поэтому открытие
 * другого проекта не перетирает предыдущий. Метаданные сессии лежат отдельно
 * (`codesage:project-meta:<id>` в `projects.ts`).
 */
const PROJECT_FILES_PREFIX = 'codesage:project:';
/** Бюджет снимка: остальное место в квоте нужно самой странице. */
export const MAX_SNAPSHOT_CHARS = 1_500_000;
/** Один файл больше этого в localStorage не кладём — это уже бинарь или бандл. */
export const MAX_FILE_CHARS = 400_000;

/** Служебные каталоги берём из одного списка продукта (`lib/core/paths.ts`). */
const IGNORED_SEGMENTS_SET = new Set(IGNORED_SEGMENTS);

/** Минимум от Storage, чтобы функции можно было тестировать без браузера. */
export interface SnapshotStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function isWorkspacePath(path: string): boolean {
  const clean = path.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean) return false;
  if (isGeneratedAssetPath(clean)) return false;
  return !clean.split('/').some((segment) => IGNORED_SEGMENTS_SET.has(segment));
}

export interface SnapshotBuild {
  snapshot: WorkspaceSnapshot;
  /** Что не попало в снимок и почему — показываем пользователю в логе. */
  skipped: string[];
  totalChars: number;
}

/**
 * Собирает снимок: служебные каталоги и гигантские файлы отбрасываются,
 * затем крупнейшие файлы уходят первыми, пока снимок не влезет в бюджет.
 */
export function buildSnapshot(
  files: Iterable<[string, string]>,
  now: number = Date.now(),
): SnapshotBuild {
  const skipped: string[] = [];
  const candidates: Array<[string, string]> = [];

  for (const [path, content] of files) {
    if (!isWorkspacePath(path) || typeof content !== 'string') {
      skipped.push(path);
      continue;
    }
    if (content.length > MAX_FILE_CHARS) {
      skipped.push(path);
      continue;
    }
    candidates.push([path, content]);
  }

  let totalChars = candidates.reduce((sum, [, content]) => sum + content.length, 0);

  if (totalChars > MAX_SNAPSHOT_CHARS) {
    // Крупные файлы выбрасываем первыми: мелкие важнее для восстановления.
    const bySizeDesc = [...candidates].sort((a, b) => b[1].length - a[1].length);
    const keep = new Set(candidates.map(([path]) => path));

    for (const [path, content] of bySizeDesc) {
      if (totalChars <= MAX_SNAPSHOT_CHARS) break;
      keep.delete(path);
      totalChars -= content.length;
      skipped.push(path);
    }

    const kept = candidates.filter(([path]) => keep.has(path));
    return {
      snapshot: { version: 1, savedAt: now, files: Object.fromEntries(kept) },
      skipped,
      totalChars,
    };
  }

  return {
    snapshot: { version: 1, savedAt: now, files: Object.fromEntries(candidates) },
    skipped,
    totalChars,
  };
}

export function getDefaultStorage(): SnapshotStorage | null {
  if (typeof window === 'undefined') return null;

  try {
    return window.localStorage;
  } catch {
    // Приватный режим Safari: доступ к localStorage бросает исключение.
    return null;
  }
}

export function projectFilesKey(sessionId: string): string {
  return `${PROJECT_FILES_PREFIX}${sessionId}`;
}

/** true — снимок сохранён; false — не влез даже после обрезки (или нет storage). */
export function saveWorkspace(
  snapshot: WorkspaceSnapshot,
  storage: SnapshotStorage | null = getDefaultStorage(),
  key: string = WORKSPACE_STORAGE_KEY,
): boolean {
  if (!storage) return false;

  let files = { ...snapshot.files };

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      storage.setItem(
        key,
        JSON.stringify({ ...snapshot, files } satisfies WorkspaceSnapshot),
      );
      return true;
    } catch {
      // Переполнение квоты: выкидываем самый большой файл и пробуем снова.
      const entries = Object.entries(files);
      if (entries.length <= 1) return false;

      entries.sort((a, b) => b[1].length - a[1].length);
      files = Object.fromEntries(entries.slice(1));
    }
  }

  return false;
}

export function loadWorkspace(
  storage: SnapshotStorage | null = getDefaultStorage(),
  key: string = WORKSPACE_STORAGE_KEY,
): WorkspaceSnapshot | null {
  if (!storage) return null;

  const raw = storage.getItem(key);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<WorkspaceSnapshot>;
    if (parsed.version !== 1 || typeof parsed.files !== 'object' || parsed.files === null) {
      return null;
    }

    const files: Record<string, string> = {};
    for (const [path, content] of Object.entries(parsed.files)) {
      if (typeof content === 'string' && isWorkspacePath(path)) files[path] = content;
    }

    if (Object.keys(files).length === 0) return null;

    return { version: 1, savedAt: parsed.savedAt ?? 0, files };
  } catch {
    return null;
  }
}

export function clearWorkspace(
  storage: SnapshotStorage | null = getDefaultStorage(),
  key: string = WORKSPACE_STORAGE_KEY,
): void {
  try {
    storage?.removeItem(key);
  } catch {
    // ignore
  }
}

/** Сохранить файлы проекта под его собственным ключом. */
export function saveProjectWorkspace(
  sessionId: string,
  snapshot: WorkspaceSnapshot,
  storage: SnapshotStorage | null = getDefaultStorage(),
): boolean {
  return saveWorkspace(snapshot, storage, projectFilesKey(sessionId));
}

/** Восстановить файлы проекта; `null` — снимка этого проекта ещё нет. */
export function loadProjectWorkspace(
  sessionId: string,
  storage: SnapshotStorage | null = getDefaultStorage(),
): WorkspaceSnapshot | null {
  return loadWorkspace(storage, projectFilesKey(sessionId));
}

export function clearProjectWorkspace(
  sessionId: string,
  storage: SnapshotStorage | null = getDefaultStorage(),
): void {
  clearWorkspace(storage, projectFilesKey(sessionId));
}
