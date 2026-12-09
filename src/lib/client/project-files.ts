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

/** Расширения, которые понимает ядро (см. src/lib/core/parser/parser.ts). */
export const SUPPORTED_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

const IGNORED_SEGMENTS = [
  "node_modules",
  ".git",
  ".next",
  ".turbo",
  ".vercel",
  "dist",
  "build",
  "out",
  "coverage",
  "vendor",
];

export const MAX_FILES = 250;
export const MAX_FILE_BYTES = 160 * 1024;
export const MAX_TOTAL_BYTES = 4 * 1024 * 1024;

export function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.?\//, "");
}

/** Пропускаем служебные папки, декларации, минифицированные бандлы и не наш язык. */
export function isSupportedPath(path: string): boolean {
  const lower = path.toLowerCase();

  if (lower.endsWith(".d.ts") || lower.endsWith(".min.js") || lower.endsWith(".min.mjs")) {
    return false;
  }

  const segments = lower.split("/");
  if (segments.some((segment) => IGNORED_SEGMENTS.includes(segment))) {
    return false;
  }

  return SUPPORTED_EXTENSIONS.some((extension) => lower.endsWith(extension));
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

/** Читает и фильтрует выбранные файлы. Возвращает только поддерживаемый код. */
export async function readProjectFiles(
  picked: PickedFile[],
  onProgress?: (done: number, total: number) => void,
): Promise<ReadResult> {
  const seen = new Set<string>();
  let skipped = 0;

  const candidates = picked
    .map((item) => ({ ...item, path: normalizePath(item.path) }))
    .filter((item) => {
      if (!isSupportedPath(item.path) || seen.has(item.path)) {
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
