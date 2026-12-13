import { loaderForPath, type WorkspaceLoader } from '@/lib/core/formats';

/**
 * Минимальный читатель VFS для сборщика: его реализует и memfs, и Map внутри
 * wasm-воркера. Полный `VirtualFileSystem` сборщику не нужен.
 */
export interface VfsFileReader {
  readFile(path: string): string | null;
  isFile(path: string): boolean;
}

/**
 * Резолвинг импортов внутри виртуальной ФС для esbuild-wasm.
 * Вынесен из compiler.ts, чтобы его можно было проверить без wasm.
 */

/** Приводим путь к виду 'src/App.tsx' — так его хранит VirtualFileSystem. */
export function normalizeVfsPath(path: string): string {
  const resolved: string[] = [];

  for (const segment of path.replace(/\\/g, '/').split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      resolved.pop();
      continue;
    }
    resolved.push(segment);
  }

  return resolved.join('/');
}

/** Варианты, которые пробуем для импорта без расширения. */
const CANDIDATE_SUFFIXES = [
  '',
  '.tsx',
  '.ts',
  '.jsx',
  '.js',
  '.mjs',
  '.cjs',
  '.mts',
  '.cts',
  '.json',
  '.css',
  '/index.tsx',
  '/index.ts',
  '/index.jsx',
  '/index.js',
  '/index.mjs',
  '/index.cjs',
] as const;

/**
 * Ищет модуль в VFS: './App' → src/App.tsx, './components' → src/components/index.tsx.
 * Возвращает путь внутри VFS или null, если модуля нет (например, это npm-пакет).
 */
export function resolveVfsRequest(
  vfs: VfsFileReader,
  importer: string,
  request: string,
): string | null {
  if (request.startsWith('.')) {
    const dir = importer.split('/').slice(0, -1).join('/');
    const joined = dir ? `${dir}/${request}` : request;
    return firstExisting(vfs, normalizeVfsPath(joined));
  }

  return firstExisting(vfs, normalizeVfsPath(request));
}

function firstExisting(vfs: VfsFileReader, base: string): string | null {
  for (const suffix of CANDIDATE_SUFFIXES) {
    const candidate = `${base}${suffix}`;
    // Каталог 'src/components' сам по себе модулем не является — нужен файл.
    if (vfs.isFile(candidate)) return candidate;
  }
  return null;
}

/**
 * Loader берётся из реестра форматов. Неизвестный путь по-прежнему считаем
 * JSON: так работает резолвинг `./data` → `data.json`, а сам вызов защищён
 * проверкой существования файла чуть выше.
 */
export function loaderFor(path: string): WorkspaceLoader {
  return loaderForPath(path) ?? 'json';
}
