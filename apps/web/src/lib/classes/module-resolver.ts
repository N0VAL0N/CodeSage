/**
 * Резолвинг импортов внутри сдачи задания — без Node и без ФС.
 *
 * Нужен и esbuild-плагину на сервере, и тестам: относительный `./math` должен
 * находить `src/math.ts`, `src/math.tsx` или `src/math/index.ts`, а выход за
 * пределы набора файлов — не находить ничего. Чистая функция без побочных
 * эффектов позволяет проверить это без wasm.
 */

const SUFFIXES = [
  '',
  '.tsx',
  '.ts',
  '.mts',
  '.cts',
  '.jsx',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '/index.tsx',
  '/index.ts',
  '/index.jsx',
  '/index.js',
] as const;

export function normalizeModulePath(path: string): string {
  const segments: string[] = [];

  for (const segment of path.replace(/\\/g, '/').split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      segments.pop();
      continue;
    }
    segments.push(segment);
  }

  return segments.join('/');
}

function dirname(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

/**
 * Ищет файл сдачи по импорту. `importer` — путь файла-источника (или пустая
 * строка для виртуальной точки входа). `exists` отдаёт наличие пути.
 */
export function resolveModuleRequest(
  importer: string,
  request: string,
  exists: (path: string) => boolean,
): string | null {
  const cleaned = request.split('?')[0].trim();
  if (cleaned.length === 0) return null;

  const base = cleaned.startsWith('.')
    ? normalizeModulePath(`${dirname(importer)}/${cleaned}`)
    : normalizeModulePath(cleaned);

  for (const suffix of SUFFIXES) {
    const candidate = `${base}${suffix}`;
    if (exists(candidate)) return candidate;
  }

  return null;
}
