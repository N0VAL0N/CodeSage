import type { SupportedLanguage } from './types';

/**
 * Форматы воркспейса в одном месте.
 *
 * Раньше «поддерживаемые расширения» были тремя независимыми списками:
 * импорт проекта знал только ts/js, папка — ещё css/html/md, а esbuild — свой
 * набор. Из-за этого CSS существовал в песочнице, но не доезжал до сборки.
 *
 * Теперь формат — это запись с расширениями и тремя возможностями:
 * - `language` — файл можно разобрать tree-sitter и положить в скелет;
 * - `loader` — файл умеет собрать esbuild-wasm;
 * - `importable` — файл попадает в импорт проекта (секреты можно исключить).
 *
 * Реестр чистый: без DOM, Node и импортов из `paths.ts`, чтобы его одинаково
 * использовали клиент, сервер и будущий десктопный слой.
 */

export type WorkspaceFormatKind = 'code' | 'style' | 'data' | 'markup' | 'text';

/** Loader, который понимает esbuild-wasm в браузере. */
export type WorkspaceLoader = 'tsx' | 'ts' | 'jsx' | 'js' | 'json' | 'css';

export interface WorkspaceFormat {
  id: string;
  kind: WorkspaceFormatKind;
  /** Расширения без точки, в нижнем регистре. Порядок важен только для UI. */
  extensions: readonly string[];
  /** Язык для парсера; null — формат живёт в песочнице, но не разбирается. */
  language: SupportedLanguage | null;
  /** Loader для предпросмотра; null — формат не участвует в бандле. */
  loader: WorkspaceLoader | null;
  /** Участвует в скелете/анализе; по умолчанию `language !== null`. */
  analyzed?: boolean;
  /** Читается в VFS; по умолчанию true. */
  workspace?: boolean;
  /** false — не тащим в импорт проекта (например, `.env` с секретами). */
  importable?: boolean;
}

export const WORKSPACE_FORMATS: readonly WorkspaceFormat[] = [
  {
    id: 'typescript',
    kind: 'code',
    extensions: ['ts', 'mts', 'cts'],
    language: 'typescript',
    loader: 'ts',
  },
  { id: 'tsx', kind: 'code', extensions: ['tsx'], language: 'tsx', loader: 'tsx' },
  {
    id: 'javascript',
    kind: 'code',
    extensions: ['js', 'mjs', 'cjs'],
    language: 'javascript',
    loader: 'js',
  },
  { id: 'jsx', kind: 'code', extensions: ['jsx'], language: 'tsx', loader: 'jsx' },
  // Python — полноценный формат: импортируется, разбирается в скелет и
  // запускается в предпросмотре через Pyodide. esbuild его не собирает.
  { id: 'python', kind: 'code', extensions: ['py'], language: 'python', loader: null },
  // Нативные языки уже есть в tree-sitter: их можно импортировать, читать и
  // анализировать; предпросмотр честно скажет, что тулчейн внешний.
  { id: 'rust', kind: 'code', extensions: ['rs'], language: 'rust', loader: null },
  { id: 'go', kind: 'code', extensions: ['go'], language: 'go', loader: null },
  { id: 'c', kind: 'code', extensions: ['c', 'h'], language: 'c', loader: null },
  {
    id: 'cpp',
    kind: 'code',
    extensions: ['cpp', 'cc', 'cxx', 'hpp', 'hh'],
    language: 'cpp',
    loader: null,
  },
  { id: 'csharp', kind: 'code', extensions: ['cs'], language: 'csharp', loader: null },
  { id: 'json', kind: 'data', extensions: ['json'], language: null, loader: 'json' },
  { id: 'css', kind: 'style', extensions: ['css'], language: null, loader: 'css' },
  // Препроцессоры показываем в редакторе, но esbuild-wasm их не собирает:
  // честный loader: null вместо тихой ошибки на первом же импорте.
  { id: 'scss', kind: 'style', extensions: ['scss', 'sass', 'less'], language: null, loader: null },
  { id: 'html', kind: 'markup', extensions: ['html', 'htm'], language: null, loader: null },
  { id: 'markdown', kind: 'text', extensions: ['md', 'mdx'], language: null, loader: null },
  { id: 'yaml', kind: 'data', extensions: ['yml', 'yaml'], language: null, loader: null },
  { id: 'toml', kind: 'data', extensions: ['toml'], language: null, loader: null },
  { id: 'text', kind: 'text', extensions: ['txt'], language: null, loader: null },
  { id: 'svg', kind: 'markup', extensions: ['svg'], language: null, loader: null },
  {
    id: 'config',
    kind: 'text',
    extensions: ['gitignore', 'editorconfig'],
    language: null,
    loader: null,
  },
  // `.env` открывается в папке, но не попадает в импорт проекта и не уходит
  // в анализ: там лежат секреты, а не код.
  { id: 'env', kind: 'text', extensions: ['env'], language: null, loader: null, importable: false },
];

const BY_EXTENSION = new Map<string, WorkspaceFormat>();

for (const format of WORKSPACE_FORMATS) {
  for (const extension of format.extensions) {
    BY_EXTENSION.set(extension, format);
  }
}

/** Расширение без точки: `src/App.tsx` → `tsx`, `.gitignore` → `gitignore`. */
export function extensionOf(path: string): string {
  const base = path.replace(/\\/g, '/').split('/').pop() ?? path;
  const dot = base.lastIndexOf('.');
  return dot < 0 ? '' : base.slice(dot + 1).toLowerCase();
}

export function formatForPath(path: string): WorkspaceFormat | null {
  return BY_EXTENSION.get(extensionOf(path)) ?? null;
}

export function languageForPath(path: string): SupportedLanguage | null {
  return formatForPath(path)?.language ?? null;
}

export function loaderForPath(path: string): WorkspaceLoader | null {
  return formatForPath(path)?.loader ?? null;
}

function analyzedFormat(format: WorkspaceFormat): boolean {
  return format.analyzed ?? format.language !== null;
}

/** Файл можно разобрать в скелет проекта. */
export function isAnalyzedPath(path: string): boolean {
  const format = formatForPath(path);
  return format !== null && analyzedFormat(format);
}

/** Файл — текст, который воркспейс умеет читать и редактировать. */
export function isWorkspaceFormatPath(path: string): boolean {
  const format = formatForPath(path);
  return format !== null && format.workspace !== false;
}

/** Файл можно отдать esbuild-wasm: js/ts/json/css. */
export function isBundlePath(path: string): boolean {
  const format = formatForPath(path);
  return format !== null && format.loader !== null;
}

/** Файл попадает в импорт проекта (без секретов вроде `.env`). */
export function isProjectImportFormatPath(path: string): boolean {
  const format = formatForPath(path);
  return format !== null && format.workspace !== false && format.importable !== false;
}

function withDots(extensions: Iterable<string>): string[] {
  return [...new Set(extensions)].map((extension) => `.${extension}`);
}

/** Код, который уходит в парсер и `/api/project/analyze`. */
export const CODE_EXTENSIONS = withDots(
  WORKSPACE_FORMATS.filter(analyzedFormat).flatMap((format) => format.extensions),
);

/** Все текстовые форматы, которые воркспейс держит в VFS. */
export const WORKSPACE_EXTENSIONS = withDots(
  WORKSPACE_FORMATS.filter((format) => format.workspace !== false).flatMap(
    (format) => format.extensions,
  ),
);

/** Форматы, которые принимает импорт проекта (без `.env`). */
export const PROJECT_IMPORT_EXTENSIONS = withDots(
  WORKSPACE_FORMATS.filter(
    (format) => format.workspace !== false && format.importable !== false,
  ).flatMap((format) => format.extensions),
);
