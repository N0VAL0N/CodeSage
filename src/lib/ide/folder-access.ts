/**
 * Доступ к настоящей папке на компьютере (File System Access API).
 *
 * Пользователь выбирает каталог вручную, браузер выдаёт handle, и дальше мы
 * можем читать проект из папки и записывать правки обратно. Разрешение
 * сохраняется между перезагрузками: handle живёт в IndexedDB.
 *
 * API есть только в Chromium, поэтому все функции сначала проверяют окружение,
 * а интерфейсы описаны локально — сборка не зависит от версии lib.dom.
 *
 * Про браузеры честно: работу даёт не имя, а наличие `showDirectoryPicker` и
 * защищённый контекст (https или localhost). Под это подходят Chrome, Edge,
 * Яндекс Браузер, Arc, Opera, Vivaldi — все на Chromium. Firefox и Safari API
 * не дают, и тогда воркспейс остаётся без записи в папку, но с импортом файлов.
 * Поэтому в UI обещаем «Chromium», а не «Chrome или Edge»: Яндекс Браузер мы
 * бы этим соврали.
 */

import { isWorkspacePath } from './persistence';

export type FolderPermissionMode = 'read' | 'readwrite';

export interface FileHandleLike {
  kind?: string;
  name: string;
  getFile(): Promise<{ text(): Promise<string> }>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}

export interface DirectoryHandleLike {
  kind?: string;
  name: string;
  values(): AsyncIterableIterator<DirectoryHandleLike | FileHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandleLike>;
  queryPermission?(options: { mode: FolderPermissionMode }): Promise<PermissionState>;
  requestPermission?(options: { mode: FolderPermissionMode }): Promise<PermissionState>;
  removeEntry?(name: string): Promise<void>;
}

const TEXT_EXTENSIONS = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'md', 'mdx', 'css', 'scss',
  'html', 'txt', 'svg', 'yml', 'yaml', 'toml', 'env', 'gitignore', 'editorconfig',
]);

export const MAX_FOLDER_FILES = 200;
export const MAX_FOLDER_FILE_CHARS = 400_000;

const HANDLE_DB = 'codesage-handles';
const HANDLE_STORE = 'workspace';
const HANDLE_KEY = 'root';

function extensionOf(path: string): string {
  const base = path.split('/').pop() ?? path;
  const dot = base.lastIndexOf('.');
  return dot === -1 ? base.toLowerCase() : base.slice(dot + 1).toLowerCase();
}

/** Бинарники и картинки в песочницу не тянем: редактору нужен только текст. */
export function isTextFile(path: string): boolean {
  if (path.split('/').pop() === 'package.json') return true;
  return TEXT_EXTENSIONS.has(extensionOf(path));
}

export function isFolderAccessSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const picker = (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  return typeof picker === 'function';
}

/** Выбор папки обязан идти из обработчика клика: браузер требует жест пользователя. */
export async function pickWorkspaceFolder(): Promise<DirectoryHandleLike | null> {
  if (!isFolderAccessSupported()) return null;

  try {
    const picker = (window as unknown as {
      showDirectoryPicker: (options?: {
        mode?: FolderPermissionMode;
        id?: string;
      }) => Promise<DirectoryHandleLike>;
    }).showDirectoryPicker;

    return await picker({ mode: 'readwrite', id: 'codesage-workspace' });
  } catch {
    // Пользователь закрыл диалог — это не ошибка.
    return null;
  }
}

export async function ensureFolderPermission(
  handle: DirectoryHandleLike,
  mode: FolderPermissionMode = 'readwrite',
): Promise<boolean> {
  try {
    if ((await handle.queryPermission?.({ mode })) === 'granted') return true;
    if ((await handle.requestPermission?.({ mode })) === 'granted') return true;
  } catch {
    return false;
  }

  // Handle без методов разрешений (старый браузер или тестовая заглушка).
  return !handle.queryPermission;
}

export interface ReadFolderResult {
  files: Record<string, string>;
  skipped: string[];
}

/** Рекурсивно читает текстовые файлы папки в виртуальную ФС. */
export async function readFolder(
  handle: DirectoryHandleLike,
  options: { maxFiles?: number; maxChars?: number } = {},
): Promise<ReadFolderResult> {
  const maxFiles = options.maxFiles ?? MAX_FOLDER_FILES;
  const maxChars = options.maxChars ?? MAX_FOLDER_FILE_CHARS;
  const files: Record<string, string> = {};
  const skipped: string[] = [];

  async function walk(current: DirectoryHandleLike, prefix: string): Promise<void> {
    for await (const entry of current.values()) {
      if (Object.keys(files).length >= maxFiles) return;

      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (!isWorkspacePath(path)) continue;

      if ('getFile' in entry && typeof entry.getFile === 'function') {
        if (!isTextFile(path)) continue;

        try {
          const text = await (entry as FileHandleLike).getFile().then((file) => file.text());
          // Бинарник в текстовой обёртке: нулевой байт — надёжный маркер.
          if (text.includes('\u0000') || text.length > maxChars) {
            skipped.push(path);
            continue;
          }
          files[path] = text;
        } catch {
          skipped.push(path);
        }
        continue;
      }

      await walk(entry as DirectoryHandleLike, path);
    }
  }

  await walk(handle, '');
  return { files, skipped };
}

/** Пишет виртуальную ФС обратно в выбранную папку, создавая подкаталоги. */
export async function writeFolder(
  handle: DirectoryHandleLike,
  files: Record<string, string>,
): Promise<{ written: string[]; failed: string[] }> {
  const written: string[] = [];
  const failed: string[] = [];

  for (const [path, content] of Object.entries(files)) {
    if (!isWorkspacePath(path)) {
      failed.push(path);
      continue;
    }

    try {
      const segments = path.split('/');
      const fileName = segments.pop() as string;
      let dir = handle;

      for (const segment of segments) {
        dir = await dir.getDirectoryHandle(segment, { create: true });
      }

      const fileHandle = await dir.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(content);
      await writable.close();
      written.push(path);
    } catch {
      failed.push(path);
    }
  }

  return { written, failed };
}


function withHandleDb<T>(run: (db: IDBDatabase) => Promise<T>): Promise<T | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);

  return new Promise<T | null>((resolve) => {
    const request = indexedDB.open(HANDLE_DB, 1);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(HANDLE_STORE)) db.createObjectStore(HANDLE_STORE);
    };

    request.onerror = () => resolve(null);
    request.onsuccess = async () => {
      try {
        resolve(await run(request.result));
      } catch {
        resolve(null);
      } finally {
        request.result.close();
      }
    };
  });
}

/** Handle переживает перезагрузку только в IndexedDB (в localStorage он не сериализуется). */
export async function saveFolderHandle(handle: DirectoryHandleLike): Promise<void> {
  await withHandleDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(HANDLE_STORE, 'readwrite');
        tx.objectStore(HANDLE_STORE).put(handle, HANDLE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

export async function loadFolderHandle(): Promise<DirectoryHandleLike | null> {
  const handle = await withHandleDb(
    (db) =>
      new Promise<DirectoryHandleLike | null>((resolve, reject) => {
        const tx = db.transaction(HANDLE_STORE, 'readonly');
        const request = tx.objectStore(HANDLE_STORE).get(HANDLE_KEY);
        request.onsuccess = () =>
          resolve((request.result as DirectoryHandleLike | undefined) ?? null);
        request.onerror = () => reject(request.error);
      }),
  );

  return handle;
}

export async function forgetFolderHandle(): Promise<void> {
  await withHandleDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(HANDLE_STORE, 'readwrite');
        tx.objectStore(HANDLE_STORE).delete(HANDLE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

