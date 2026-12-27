import { PROJECT_IMPORT_EXTENSIONS, WORKSPACE_EXTENSIONS } from "@/lib/core/formats";
import {
  isProjectImportPath,
  isSupportedPath,
  normalizeProjectPath,
  SUPPORTED_EXTENSIONS,
} from "@/lib/core/paths";

export interface PickedFile {
  path: string;
  file: File;
}

export interface ProjectFile {
  path: string;
  content: string;
}

export interface ReadResult {
  files: ProjectFile[];
  skipped: number;
  totalBytes: number;
  truncated: boolean;
}

/**
 * Форматы воркспейса (см. `src/lib/core/formats.ts`):
 * `SUPPORTED_EXTENSIONS` — только анализируемый код,
 * `WORKSPACE_EXTENSIONS` — всё, что живёт в VFS,
 * `PROJECT_IMPORT_EXTENSIONS` — что принимает импорт проекта.
 */
export {
  isProjectImportPath,
  isSupportedPath,
  PROJECT_IMPORT_EXTENSIONS,
  SUPPORTED_EXTENSIONS,
  WORKSPACE_EXTENSIONS,
};

/**
 * Те же 600 файлов, что и у импорта папки: проект из нескольких сотен
 * исходников должен помещаться целиком (тесты и `.d.ts` теперь тоже
 * остаются в песочнице).
 */
export const MAX_FILES = 600;
export const MAX_FILE_BYTES = 160 * 1024;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024;

export function normalizePath(path: string): string {
  return normalizeProjectPath(path);
}

/** Файлы из `<input type="file" multiple webkitdirectory>` или обычного выбора файлов. */
export function collectFromFileList(list: FileList | null): PickedFile[] {
  if (!list) return [];

  return Array.from(list).map((file) => ({
    path: normalizePath(file.webkitRelativePath || file.name),
    file,
  }));
}

async function readEntryFile(entry: FileSystemFileEntry): Promise<File | null> {
  try {
    return await new Promise<File>((resolve, reject) => entry.file(resolve, reject));
  } catch {
    return null;
  }
}

async function readDirectoryEntries(directory: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = directory.createReader();
  const children: FileSystemEntry[] = [];

  for (;;) {
    let batch: FileSystemEntry[] = [];
    try {
      batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    } catch {
      break;
    }
    if (batch.length === 0) break;
    children.push(...batch);
  }

  return children;
}

async function walkEntry(entry: FileSystemEntry): Promise<PickedFile[]> {
  if (entry.isFile) {
    const file = await readEntryFile(entry as FileSystemFileEntry);
    return file ? [{ path: normalizePath(entry.fullPath), file }] : [];
  }

  if (entry.isDirectory) {
    const children = await readDirectoryEntries(entry as FileSystemDirectoryEntry);
    const nested = await Promise.all(children.map((child) => walkEntry(child)));
    return nested.flat();
  }

  return [];
}

/** Папки из drag&drop: обходим дерево через FileSystemEntry. */
export async function collectFromDataTransfer(data: DataTransfer): Promise<PickedFile[]> {
  const items = Array.from(data.items ?? []).filter((item) => item.kind === "file");
  const picked: PickedFile[] = [];

  for (const item of items) {
    const entry = item.webkitGetAsEntry?.();
    if (!entry) {
      const file = item.getAsFile();
      if (file) picked.push({ path: normalizePath(file.name), file });
      continue;
    }
    picked.push(...(await walkEntry(entry)));
  }

  return picked;
}

/** Читает и фильтрует выбранные файлы. Возвращает все текстовые форматы воркспейса. */
export async function readProjectFiles(
  picked: PickedFile[],
  onProgress?: (done: number, total: number) => void,
): Promise<ReadResult> {
  const seen = new Set<string>();
  let skipped = 0;

  const candidates = picked
    .map((item) => ({ ...item, path: normalizePath(item.path) }))
    .filter((item) => {
      if (!isProjectImportPath(item.path) || seen.has(item.path)) {
        skipped += 1;
        return false;
      }
      seen.add(item.path);
      return true;
    })
    .sort((a, b) => a.path.localeCompare(b.path));

  const files: ProjectFile[] = [];
  let totalBytes = 0;
  let truncated = false;

  for (let index = 0; index < candidates.length; index += 1) {
    const item = candidates[index];

    if (files.length >= MAX_FILES || totalBytes + item.file.size > MAX_TOTAL_BYTES) {
      truncated = true;
      skipped += candidates.length - index;
      break;
    }

    if (item.file.size > MAX_FILE_BYTES) {
      skipped += 1;
      onProgress?.(index + 1, candidates.length);
      continue;
    }

    const content = await item.file.text();
    if (content.length === 0) {
      skipped += 1;
      onProgress?.(index + 1, candidates.length);
      continue;
    }

    totalBytes += item.file.size;
    files.push({ path: item.path, content });
    onProgress?.(index + 1, candidates.length);
  }

  return { files, skipped, totalBytes, truncated };
}
