import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Проверка лицензий зависимостей для коммерческого использования.
 *
 * Политика: MIT/ISC/Apache-2.0/BSD/MPL-2.0/LGPL-3.0 (без модификации самой
 * библиотеки) допустимы. GPL/AGPL/SSPL/BUSL/UNLICENSED и NC-лицензии — нет.
 * Это не «убрать всё западное»: страна библиотеки не влияет на 152-ФЗ, а вот
 * копилефт влияет на право продавать продукт.
 *
 * Почему обход `node_modules`, а не lock-файл: репозиторий — pnpm-монорепо
 * (`pnpm-lock.yaml` не хранит поле `license`), поэтому источник правды —
 * установленные пакеты: `node_modules/.pnpm` (pnpm), `node_modules/<pkg>`
 * (npm) и `apps/web/node_modules` (ссылки воркспейса). Дубликаты по
 * «имя@версия» схлопываются, поэтому счётчик не зависит от менеджера пакетов.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** apps/web — корень приложения, воркспейсы лежат на два уровня выше. */
const APP_DIR = path.resolve(HERE, '..');
const REPO_ROOT = path.resolve(APP_DIR, '..', '..');

const ALLOWED = [
  'MIT',
  'ISC',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'BlueOak-1.0.0',
  'CC0-1.0',
  'CC-BY-4.0',
  'Unlicense',
  'WTFPL',
  'Zlib',
  'AFL-2.1',
  'MPL-2.0',
  'LGPL-3.0',
  'LGPL-2.1',
  'Python-2.0',
];

const FORBIDDEN = /(^|[\s(])(A?GPL|SSPL|BUSL|UNLICENSED|CC-BY-NC|Commons-Clause)/i;

function tokens(expression) {
  return expression
    .replace(/[()]/g, ' ')
    .split(/\s+(?:AND|OR)\s+|\s+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

function allowed(expression) {
  if (!expression || expression === 'UNKNOWN') return false;
  if (FORBIDDEN.test(expression)) return false;

  return tokens(expression).every((token) =>
    ALLOWED.some((license) => token === license || token.startsWith(`${license}-`)),
  );
}

/** Сами воркспейсы (apps/web, packages/content) — тоже часть поставки. */
const workspaces = [
  path.join(APP_DIR, 'package.json'),
  path.join(REPO_ROOT, 'packages', 'content', 'package.json'),
].filter((file) => existsSync(file));

const roots = [
  path.join(APP_DIR, 'node_modules'),
  path.join(REPO_ROOT, 'node_modules'),
  path.join(REPO_ROOT, 'packages', 'content', 'node_modules'),
].filter((dir) => existsSync(dir));

const seen = new Set();
const visitedDirs = new Set();

function readPackage(dir) {
  const file = path.join(dir, 'package.json');
  if (!existsSync(file)) return null;

  try {
    const meta = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof meta.name !== 'string' || typeof meta.version !== 'string') return null;

    return {
      name: meta.name,
      version: meta.version,
      license: typeof meta.license === 'string' ? meta.license : 'UNKNOWN',
    };
  } catch {
    // Битый или недописанный package.json (например, во время установки) пропускаем.
    return null;
  }
}

/**
 * Обходит дерево `node_modules`: заходит и в `.pnpm` (там лежат настоящие
 * пакеты pnpm), и во вложенные `node_modules` npm-раскладки. Симлинки
 * воркспейса разыменовываются, циклы отсекаются по realpath каталога.
 */
function scan(dir, depth) {
  if (depth > 4) return;

  let real;
  try {
    real = realpathSync(dir);
  } catch {
    return;
  }
  if (visitedDirs.has(real)) return;
  visitedDirs.add(real);

  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (entry.name === '.bin' || entry.name === '.cache') continue;

    const full = path.join(dir, entry.name);
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;

    try {
      if (!statSync(full).isDirectory()) continue;
    } catch {
      continue;
    }

    if (entry.name === '.pnpm') {
      for (const storeEntry of readdirSync(full, { withFileTypes: true })) {
        if (!storeEntry.isDirectory()) continue;
        scan(path.join(full, storeEntry.name, 'node_modules'), depth + 1);
      }
      continue;
    }

    if (entry.name.startsWith('@')) {
      // Скоуп: @scope/<pkg> — пакеты лежат на уровень ниже.
      for (const scoped of readdirSync(full, { withFileTypes: true })) {
        if (!scoped.isDirectory() && !scoped.isSymbolicLink()) continue;
        const scopedDir = path.join(full, scoped.name);
        const pkg = readPackage(scopedDir);
        if (pkg) record(pkg);
        scan(path.join(scopedDir, 'node_modules'), depth + 1);
      }
      continue;
    }

    const pkg = readPackage(full);
    if (pkg) record(pkg);
    scan(path.join(full, 'node_modules'), depth + 1);
  }
}

const packages = [];

function record(pkg) {
  const key = `${pkg.name}@${pkg.version}`;
  if (seen.has(key)) return;
  seen.add(key);
  packages.push(pkg);
}

// Воркспейсы — не зависимости: помечаем их в `seen`, чтобы symlink
// `apps/web/node_modules/@codesage/content` не попал в отчёт как UNLICENSED.
for (const file of workspaces) {
  const meta = JSON.parse(readFileSync(file, 'utf8'));
  seen.add(`${meta.name}@${meta.version ?? '0.0.0'}`);
}

for (const root of roots) scan(root, 0);

const counts = new Map();
const violations = [];

for (const pkg of packages) {
  counts.set(pkg.license, (counts.get(pkg.license) ?? 0) + 1);
  if (!allowed(pkg.license)) violations.push(pkg);
}

console.log(`Проверено пакетов: ${packages.length}`);
for (const [license, count] of [...counts].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${license}: ${count}`);
}

if (violations.length > 0) {
  console.error('\nЛицензии, несовместимые с коммерческим использованием:');
  for (const pkg of violations.slice(0, 50)) {
    console.error(`  ${pkg.name}@${pkg.version} — ${pkg.license}`);
  }
  process.exit(1);
}

console.log('\nOK: запрещённых копилефт/NC-лицензий нет.');
