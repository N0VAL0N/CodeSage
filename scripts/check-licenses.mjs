import { readFileSync } from 'node:fs';

/**
 * Проверка лицензий зависимостей для коммерческого использования.
 *
 * Политика: MIT/ISC/Apache-2.0/BSD/MPL-2.0/LGPL-3.0 (без модификации самой
 * библиотеки) допустимы. GPL/AGPL/SSPL/BUSL/UNLICENSED и NC-лицензии — нет.
 * Это не «убрать всё западное»: страна библиотеки не влияет на 152-ФЗ, а вот
 * копилефт влияет на право продавать продукт.
 */

const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));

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

const packages = Object.entries(lock.packages ?? {})
  .filter(([path]) => path.length > 0)
  .map(([path, meta]) => ({
    name: path.replace(/^.*node_modules\//, ''),
    license: typeof meta.license === 'string' ? meta.license : 'UNKNOWN',
  }));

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
    console.error(`  ${pkg.name} — ${pkg.license}`);
  }
  process.exit(1);
}

console.log('\nOK: запрещённых копилефт/NC-лицензий нет.');
