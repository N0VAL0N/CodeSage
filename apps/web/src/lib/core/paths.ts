/**
 * Политика отбора файлов. Чистая логика без Node/DOM API, чтобы её одинаково
 * использовали клиент (импорт папки) и ядро (pipeline).
 *
 * Уровней строгости два, и путать их нельзя:
 * - `isIgnoredPath` — зависимости, сборки, тулчейны и сгенерированные ассеты:
 *   их нет ни в песочнице, ни в анализе;
 * - `isAnalysisExcludedPath` — то же плюс тесты, декларации и минифицированные
 *   бандлы: в песочнице они остаются (проект виден целиком, как на диске), а в
 *   скелет не идут — строковые примеры инъекций в тестах детектор принимает за
 *   атаку и блокирует весь проект (импорт собственного репозитория падал так).
 */

import {
  CODE_EXTENSIONS,
  isAnalyzedPath,
  isProjectImportFormatPath,
  isWorkspaceFormatPath,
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

/**
 * Каталоги зависимостей, сборок и тулчейнов: не исходники проекта.
 *
 * Список один на весь продукт: им пользуются импорт папки, импорт проекта,
 * снимок в localStorage (`persistence.ts`) и запись правок обратно на диск.
 * Новый каталог добавляй сюда, а не в отдельный список.
 */
export const IGNORED_SEGMENTS = [
  "node_modules",
  ".git",
  ".next",
  ".turbo",
  ".vercel",
  ".runtime",
  "dist",
  "build",
  "out",
  "coverage",
  "target",
  "vendor",
];

/** Тесты и фикстуры: в песочнице они есть, в скелет не идут. */
const ANALYSIS_SKIPPED_SEGMENTS = [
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
const TEST_FILE_PATTERN = /\.(test|spec|stories|bench)\.[^/]+$/;

/**
 * Сгенерированные ассеты: копии `node_modules` в `public` (`monaco`, `wasm`,
 * `esbuild`). Это не исходники проекта, а сотни минифицированных файлов: они
 * не должны занимать лимит импорта и бюджет снимка.
 */
const GENERATED_ASSET_SEGMENTS = ["monaco", "wasm", "esbuild"];

/** Приводим путь к виду `src/app/page.tsx` на любой платформе. */
export function normalizeProjectPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.?\//, "");
}

/** Путь под `public/` содержит сгенерированные ассеты (`monaco`, `wasm`, `esbuild`). */
export function isGeneratedAssetPath(path: string): boolean {
  const segments = normalizeProjectPath(path).toLowerCase().split("/");
  const publicIndex = segments.indexOf("public");
  if (publicIndex < 0) return false;

  return segments
    .slice(publicIndex + 1)
    .some((segment) => GENERATED_ASSET_SEGMENTS.includes(segment));
}

/** Зависимости, сборки и сгенерированные ассеты: не исходники вообще. */
export function isIgnoredPath(path: string): boolean {
  const lower = normalizeProjectPath(path).toLowerCase();

  if (isGeneratedAssetPath(lower)) return true;

  return lower.split("/").some((segment) => IGNORED_SEGMENTS.includes(segment));
}

/** Путь не идёт в анализ: тесты, декларации, минифицированные бандлы и служебное. */
export function isAnalysisExcludedPath(path: string): boolean {
  const lower = normalizeProjectPath(path).toLowerCase();

  if (isIgnoredPath(lower)) return true;

  if (lower.endsWith(".d.ts") || lower.endsWith(".min.js") || lower.endsWith(".min.mjs")) {
    return true;
  }

  if (TEST_FILE_PATTERN.test(lower)) return true;

  return lower.split("/").some((segment) => ANALYSIS_SKIPPED_SEGMENTS.includes(segment));
}

/** Путь содержит код, который ядро умеет парсить. */
export function isSupportedPath(path: string): boolean {
  const lower = normalizeProjectPath(path).toLowerCase();

  if (isAnalysisExcludedPath(lower)) {
    return false;
  }

  return isAnalyzedPath(lower);
}

/**
 * Путь — текст, который воркспейс держит в VFS и показывает в редакторе.
 * Шире анализа: сюда входят CSS, JSON, HTML, документация и тесты.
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
