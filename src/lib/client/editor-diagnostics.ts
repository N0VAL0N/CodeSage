/**
 * Диагностика редактора для внешних пакетов.
 *
 * В браузерной песочнице нет node_modules: ссылки на react/react-dom без
 * package.json давали десятки красных подчёркиваний, хотя предпросборка честно
 * собирает React из esm.sh. Здесь — чистая логика: какие внешние пакеты
 * импортирует файл и стоит ли показать баннер «внешние зависимости не
 * установлены». Monaco дополнительно игнорирует коды неразрешённых модулей и
 * получает лёгкие типы React, чтобы JSX не светился ошибками.
 */

/** Коды TypeScript «не найден модуль/декларация»: их скрываем для внешних пакетов. */
export const EXTERNAL_DIAGNOSTIC_CODES = [2307, 2792, 7016] as const;

const IMPORT_RE =
  /(?:from\s+|import\s+|require\s*\(\s*)["']([^"']+)["']|(?:^|\n)\s*import\s+["']([^"']+)["']/g;

/** Имя пакета из спецификатора: `react-dom/client` → `react-dom`, `@scope/pkg/x` → `@scope/pkg`. */
export function packageNameFromSpecifier(specifier: string): string {
  if (specifier.startsWith('@')) {
    const [scope, name] = specifier.split('/');
    return name ? `${scope}/${name}` : specifier;
  }
  return specifier.split('/')[0] ?? specifier;
}

/** Внешние (не относительные и не алиасные `@/`) импорты файла. */
export function externalPackageImports(source: string): string[] {
  const packages: string[] = [];
  const seen = new Set<string>();

  for (const match of source.matchAll(IMPORT_RE)) {
    const specifier = match[1] ?? match[2] ?? '';
    if (!specifier) continue;
    if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('@/')) {
      continue;
    }
    if (specifier.startsWith('node:')) continue;

    const name = packageNameFromSpecifier(specifier);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    packages.push(name);
  }

  return packages;
}

/**
 * Показать баннер о внешних зависимостях: импорты есть, а package.json нет —
 * значит зависимости точно не объявлены и не установлены.
 */
export function missingExternalPackages(
  source: string,
  files: readonly string[],
): string[] {
  const imports = externalPackageImports(source);
  if (imports.length === 0) return [];
  if (files.some((path) => path.replace(/^\/+/, '') === 'package.json')) return [];
  return imports;
}

/**
 * Мини-типы React для Monaco: JSX и хуки не краснеют без node_modules.
 * Это только подсказки редактора, в сборку и на сервер они не уходят.
 */
export const REACT_TYPE_STUB = `
declare module "react" {
  export type ReactNode = any;
  export type ReactElement = any;
  export type FC<P = {}> = (props: P) => any;
  export type CSSProperties = Record<string, string | number>;
  export function useState<T>(initial: T | (() => T)): [T, (value: T | ((prev: T) => T)) => void];
  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useMemo<T>(factory: () => T, deps: readonly unknown[]): T;
  export function useCallback<T extends (...args: any[]) => any>(fn: T, deps: readonly unknown[]): T;
  export function useRef<T>(initial: T): { current: T };
  export const Fragment: any;
  const React: any;
  export default React;
}
declare module "react-dom/client" {
  export function createRoot(container: Element | null): { render(node: any): void };
}
declare module "react/jsx-runtime" {
  export const jsx: any;
  export const jsxs: any;
  export const Fragment: any;
}
declare namespace JSX {
  interface Element {}
  interface IntrinsicElements { [elemName: string]: any; }
}
`;
