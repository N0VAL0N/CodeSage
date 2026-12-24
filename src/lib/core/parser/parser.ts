import { Parser, Language } from 'web-tree-sitter';
import { languageForPath } from '../formats';
import type { ParsedSource, SupportedLanguage } from '../types';

let parserInitialized = false;
const languageCache = new Map<SupportedLanguage, Language>();

/** Грамматики лежат в public/wasm: браузер забирает их статикой, Node — с диска. */
const GRAMMAR_DIR = ['public', 'wasm'] as const;

/** Имена wasm-грамматик не всегда совпадают с id языка (`csharp` → `c-sharp`). */
const GRAMMAR_FILES: Partial<Record<SupportedLanguage, string>> = {
  csharp: 'tree-sitter-c-sharp.wasm',
};

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * В воркере `window` нет, но окружение всё равно браузерное: fetch,
 * `location` и статические файлы из public доступны. Проверка только по
 * `window` отправляла воркер в Node-ветку с `node:fs` и ломала разбор.
 */
function isBrowserRuntime(): boolean {
  // В воркере есть `self`, но нет `window` и `document`; в Node нет ни одного.
  return typeof window !== 'undefined' || (typeof self !== 'undefined' && typeof document === 'undefined');
}

export async function initParser() {
  if (!parserInitialized) {
    // В браузере и воркере web-tree-sitter ищет свой wasm рядом с чанком.
    // Путь из public предсказуем и не зависит от того, как бандлер назвал чанк.
    await Parser.init(
      isBrowserRuntime() ? { locateFile: () => '/wasm/web-tree-sitter.wasm' } : undefined,
    );
    parserInitialized = true;
  }
}

/**
 * Язык берётся из реестра форматов: один список расширений на импорт, VFS,
 * парсер и esbuild. Python, Rust, Go, C, C++ и C# разбираются в скелет;
 * JS/TS дополнительно собирает esbuild, Python исполняет Pyodide.
 */
export function detectLanguage(filePath: string): SupportedLanguage | null {
  return languageForPath(filePath);
}

/**
 * Читает .wasm с грамматикой.
 *
 * Браузер (playground) — fetch по абсолютному URL из public/wasm.
 * Node (API-роуты, vitest, скрипты) — с диска: `fetch('/wasm/...')` в Node
 * падает на относительном URL, из-за чего раньше молча не разбирался ни один файл.
 */
async function readGrammarFile(language: SupportedLanguage): Promise<Uint8Array> {
  const fileName = GRAMMAR_FILES[language] ?? `tree-sitter-${language}.wasm`;
  if (isBrowserRuntime()) {
    const response = await fetch(`/wasm/${fileName}`);
    if (!response.ok) throw new Error(`HTTP ${response.status} на /wasm/${fileName}`);
    return new Uint8Array(await response.arrayBuffer());
  }

  const { readFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  return new Uint8Array(await readFile(join(process.cwd(), ...GRAMMAR_DIR, fileName)));
}

async function getLanguage(language: SupportedLanguage): Promise<Language> {
  const cached = languageCache.get(language);
  if (cached) return cached;

  try {
    const bytes = await readGrammarFile(language);
    const loaded = await Language.load(bytes);
    languageCache.set(language, loaded);
    return loaded;
  } catch (error) {
    throw new Error(`Не удалось загрузить грамматику ${language}: ${toMessage(error)}`);
  }
}

export async function parseSource(filePath: string, source: string): Promise<ParsedSource> {
  await initParser();
  const language = detectLanguage(filePath);

  if (!language) {
    throw new Error(`Unsupported file extension: ${filePath}`);
  }

  const grammar = await getLanguage(language);

  const parser = new Parser();
  parser.setLanguage(grammar);
  const tree = parser.parse(source);

  if (!tree) throw new Error(`Failed to parse ${filePath}`);
  return { filePath, language, source, tree };
}