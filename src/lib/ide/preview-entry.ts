/**
 * Определение точки входа предпросмотра по набору файлов песочницы.
 *
 * Вынесено из движка чистой функцией: список приоритетов должен быть один для
 * клиента, тестов и будущего серверного раннера. JS/TS собирает esbuild,
 * HTML встраивает локальные стили и скрипты, CSS показывает образец страницы,
 * Python исполняется через Pyodide (лениво, из CDN).
 */

export type PreviewKind = 'bundle' | 'html' | 'style' | 'python' | 'native';

export interface PreviewEntry {
  kind: PreviewKind;
  path: string;
  /** Для native — человекочитаемое имя языка для честной ошибки. */
  language?: string;
}

const BUNDLE_ENTRIES = [
  'src/main.tsx',
  'main.tsx',
  'src/main.ts',
  'main.ts',
  'src/main.jsx',
  'main.jsx',
  'src/main.js',
  'main.js',
  'src/index.tsx',
  'index.tsx',
  'src/index.ts',
  'index.ts',
  'src/App.tsx',
  'App.tsx',
  'src/App.jsx',
  'App.jsx',
] as const;

const HTML_ENTRIES = ['index.html', 'public/index.html', 'src/index.html'] as const;
const STYLE_ENTRIES = ['src/styles.css', 'styles.css', 'src/style.css', 'style.css', 'src/App.css'] as const;
const PYTHON_ENTRIES = ['src/main.py', 'main.py', 'app.py', 'src/app.py'] as const;
const NATIVE_ENTRIES: ReadonlyArray<{ path: string; language: string }> = [
  { path: 'src/main.rs', language: 'Rust' },
  { path: 'main.rs', language: 'Rust' },
  { path: 'src/main.go', language: 'Go' },
  { path: 'main.go', language: 'Go' },
  { path: 'src/main.cpp', language: 'C++' },
  { path: 'main.cpp', language: 'C++' },
  { path: 'src/main.c', language: 'C' },
  { path: 'main.c', language: 'C' },
  { path: 'src/Program.cs', language: 'C#' },
  { path: 'Program.cs', language: 'C#' },
];

function firstExisting(files: readonly string[], candidates: readonly string[]): string | null {
  const set = new Set(files.map((path) => path.replace(/^\/+/, '')));
  return candidates.find((path) => set.has(path)) ?? null;
}

export function detectPreviewEntry(files: readonly string[]): PreviewEntry | null {
  const clean = files.map((path) => path.replace(/^\/+/, ''));

  const bundle = firstExisting(clean, BUNDLE_ENTRIES);
  if (bundle) return { kind: 'bundle', path: bundle };

  const html = firstExisting(clean, HTML_ENTRIES) ??
    clean.find((path) => /\.html?$/i.test(path)) ?? null;
  if (html) return { kind: 'html', path: html };

  const style = firstExisting(clean, STYLE_ENTRIES) ??
    clean.find((path) => /\.css$/i.test(path)) ?? null;
  if (style) return { kind: 'style', path: style };

  const python = firstExisting(clean, PYTHON_ENTRIES) ??
    clean.find((path) => /\.py$/i.test(path)) ?? null;
  if (python) return { kind: 'python', path: python };

  for (const candidate of NATIVE_ENTRIES) {
    if (clean.includes(candidate.path)) {
      return { kind: 'native', path: candidate.path, language: candidate.language };
    }
  }

  return null;
}

export function previewUnavailableMessage(entry: PreviewEntry): string {
  if (entry.kind === 'native') {
    return (
      `Предпросмотр в браузере собирает JS/TS, HTML/CSS и Python (Pyodide). ` +
      `${entry.path} (${entry.language ?? 'нативный язык'}) можно редактировать и анализировать, ` +
      'но собирать его нужно во внешнем тулчейне.'
    );
  }
  return 'Не найдена точка входа для предпросмотра.';
}
