/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Копирует wasm-ассеты из node_modules в public/, чтобы Next.js отдавал их статикой.
 *
 * Почему не в git: 8 грамматик (~8.7 МБ) + esbuild.wasm (~13 МБ) — это 22 МБ бинарей,
 * которые нужно держать в синхроне с версиями пакетов. `postinstall`/`predev`/`prebuild`
 * вызывают этот скрипт, а он кэширует результат: файлы с тем же размером не перезаписываются.
 * --force перекачивает всё заново.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const force = process.argv.includes('--force');

// Ровно те грамматики, которые использует src/lib/core/parser/parser.ts.
const GRAMMARS = [
  'tree-sitter-javascript.wasm',
  'tree-sitter-typescript.wasm',
  'tree-sitter-tsx.wasm',
  'tree-sitter-python.wasm',
  'tree-sitter-rust.wasm',
  'tree-sitter-go.wasm',
  'tree-sitter-c.wasm',
  'tree-sitter-cpp.wasm',
  'tree-sitter-c-sharp.wasm',
];

const JOBS = [
  {
    from: path.join(ROOT, 'node_modules', '@2h2d', 'tree-sitter-wasms', 'wasm'),
    to: path.join(ROOT, 'public', 'wasm'),
    files: GRAMMARS,
  },
  {
    from: path.join(ROOT, 'node_modules', 'esbuild-wasm'),
    to: path.join(ROOT, 'public', 'esbuild'),
    files: ['esbuild.wasm'],
  },
];

// Monaco раздаётся локально: редактор не должен зависеть от CDN в аудитории.
const MONACO = {
  from: path.join(ROOT, 'node_modules', 'monaco-editor', 'min', 'vs'),
  to: path.join(ROOT, 'public', 'monaco', 'vs'),
  marker: '.codesage-version',
};

function syncMonacoVersion() {
  const packagePath = path.join(ROOT, 'node_modules', 'monaco-editor', 'package.json');
  if (!fs.existsSync(MONACO.from) || !fs.existsSync(packagePath)) {
    missing.push('node_modules/monaco-editor/min/vs');
    return;
  }

  const version = JSON.parse(fs.readFileSync(packagePath, 'utf8')).version;
  const marker = path.join(MONACO.to, MONACO.marker);
  if (!force && fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').trim() === version) {
    console.log('Monaco уже на месте: ' + version);
    return;
  }

  fs.rmSync(MONACO.to, { recursive: true, force: true });
  fs.mkdirSync(MONACO.to, { recursive: true });
  fs.cpSync(MONACO.from, MONACO.to, { recursive: true });
  fs.writeFileSync(marker, version);
  console.log('Monaco скопирован: ' + version);
}

function relative(target) {
  return path.relative(ROOT, target).replace(/\\/g, '/');
}

function isUpToDate(source, target) {
  if (force || !fs.existsSync(target)) return false;
  return fs.statSync(source).size === fs.statSync(target).size;
}

let copied = 0;
const cached = [];
const missing = [];

for (const job of JOBS) {
  fs.mkdirSync(job.to, { recursive: true });

  for (const file of job.files) {
    const source = path.join(job.from, file);
    const target = path.join(job.to, file);

    if (!fs.existsSync(source)) {
      missing.push(relative(source));
      continue;
    }

    if (isUpToDate(source, target)) {
      cached.push(file);
      continue;
    }

    fs.copyFileSync(source, target);
    copied += 1;
    console.log(`✅ ${relative(target)} ← ${relative(source)}`);
  }
}

syncMonacoVersion();

if (copied > 0) {
  console.log(`📦 Скопировано файлов: ${copied}`);
}

if (cached.length > 0) {
  console.log(`♻️  Уже на месте (${cached.length}): ${cached.join(', ')}`);
}

if (missing.length > 0) {
  console.error(`❌ В node_modules нет wasm: ${missing.join(', ')}. Выполните npm install.`);
  process.exitCode = 1;
}
