/**
 * Политика отбора файлов для анализа. Чистая логика без Node/DOM API,
 * чтобы её одинаково использовали клиент (чтение папки) и ядро (pipeline).
 */

import {
  CODE_EXTENSIONS,
  isAnalyzedPath,
  isProjectImportFormatPath,
  isWorkspaceFormatPath,
} from "./formats";

export {
  CODE_EXTENSIONS,
  PROJECT_IMPORT_EXTENSIONS,
  WORKSPACE_EXTENSIONS,
  WORKSPACE_FORMATS,
  extensionOf,
  formatForPath,
  isAnalyzedPath,
  isBundlePath,
  isProjectImportFormatPath,
  isWorkspaceFormatPath,
  languageForPath,
  loaderForPath,
} from "./formats";

/**
 * Расширения, которые ядро умеет парсить (см.
 * src/lib/core/parser/parser.ts).
 *
 * Список выводится из `WORKSPACE_FORMATS`: формат с `language: null` живёт в
 * песочнице, но в скелет не попадает.
 *
 * Python-грамматика подключена в парсере и покрыта тестами экстрактора, но в
 * список она не входит осознанно: `detectInjection` считает `.py` скриптом
 * (`script_like`) и блокирует весь проект. Анализ Python-проектов — отдельная
 * задача; добавлять `.py` сюда раньше неё значит гарантированно ловить блок.
 */
export const SUPPORTED_EXTENSIONS = CODE_EXTENSIONS;

/** Служебные папки: не код проекта, в скелете не нужны. */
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
  // Тесты и фикстуры. Тела тестов в скелете бесполезны, а строковые примеры
  // prompt-инъекций в тестах детектор принимает за атаку и блокирует весь проект
  // (импорт собственного репозитория падал именно так).
  "__tests__",
  "__mocks__",
  "__snapshots__",
  "__fixtures__",
  "test",
  "tests",
  "e2e",
  "cypress",
  "playwright",
];

/** Тестовые файлы рядом с исходниками: foo.test.ts, foo.spec.tsx, foo.stories.tsx. */
const IGNORED_FILE_PATTERN = /\.(test|spec|stories|bench)\.[^/]+$/;

/** Приводим путь к виду `src/app/page.tsx` на любой платформе. */
export function normalizeProjectPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.?\//, "");
}

/** Декларации, минифицированные бандлы, тестовые и служебные пути. */
export function isIgnoredPath(path: string): boolean {
  const lower = normalizeProjectPath(path).toLowerCase();

  if (lower.endsWith(".d.ts") || lower.endsWith(".min.js") || lower.endsWith(".min.mjs")) {
    return true;
  }

  if (IGNORED_FILE_PATTERN.test(lower)) {
    return true;
  }

  return lower.split("/").some((segment) => IGNORED_SEGMENTS.includes(segment));
}

/** Путь содержит код, который ядро умеет парсить. */
export function isSupportedPath(path: string): boolean {
  const lower = normalizeProjectPath(path).toLowerCase();

  if (isIgnoredPath(lower)) {
    return false;
  }

  return isAnalyzedPath(lower);
}

/**
 * Путь — текст, который воркспейс держит в VFS и показывает в редакторе.
 * Шире анализа: сюда входят CSS, JSON, HTML и документация.
 */
export function isWorkspaceTextPath(path: string): boolean {
  const lower = normalizeProjectPath(path).toLowerCase();

  if (isIgnoredPath(lower)) {
    return false;
  }

  return isWorkspaceFormatPath(lower);
}

/** Путь можно предложить в импорте проекта: без `.env` и других секретов. */
export function isProjectImportPath(path: string): boolean {
  const lower = normalizeProjectPath(path).toLowerCase();

  if (isIgnoredPath(lower)) {
    return false;
  }

  return isProjectImportFormatPath(lower);
}
