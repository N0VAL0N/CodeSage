/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Копирует wasm-ассеты из node_modules в public/, чтобы Next.js отдавал их статикой.
 *
 * Почему не в git: 8 грамматик (~8.7 МБ) + esbuild.wasm (~13 МБ) — это 22 МБ бинарей,
 * которые нужно держать в синхроне с версиями пакетов. Скрипт вызывают `postinstall`,
 * `dev` и `build` (не `pre*`-хуки: turbo и pnpm их не запускают), а он кэширует
 * результат: файлы с тем же размером не перезаписываются.
 * --force перекачивает всё заново.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const force = process.argv.includes('--force');

/**
 * В pnpm-монорепо зависимости лежат либо в `apps/web/node_modules` (ссылки
 * воркспейса), либо в корневом `node_modules/.pnpm` — ищем ближайший
 * `node_modules` вверх по дереву, чтобы скрипт работал в обеих раскладках.
 * Каталог должен содержать нужный пакет: пустой `node_modules/.vite` от Vitest
 * за настоящий не считаем.
 */
function findNodeModules(start, marker = 'esbuild-wasm') {
  let dir = start;
  let fallback = null;

  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(dir, 'node_modules');
    if (fs.existsSync(candidate)) {
      if (fs.existsSync(path.join(candidate, marker))) return candidate;
      fallback ??= candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  return fallback ?? path.join(start, 'node_modules');
}

const NODE_MODULES = findNodeModules(ROOT);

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
    from: path.join(NODE_MODULES, '@2h2d', 'tree-sitter-wasms', 'wasm'),
    to: path.join(ROOT, 'public', 'wasm'),
    files: GRAMMARS,
  },
  {
    from: path.join(NODE_MODULES, 'esbuild-wasm'),
    to: path.join(ROOT, 'public', 'esbuild'),
    files: ['esbuild.wasm'],
  },
  // Серверный рантайм esbuild-wasm (скрытые тесты сдачи). Пакет читает
  // `esbuild.wasm` и `wasm_exec_node.js` из своего каталога в рантайме, поэтому
  // копия лежит внутри apps/web: трассировщик Next добирает её в serverless-бандл
  // через outputFileTracingIncludes (`./.runtime/esbuild-wasm/**`), а глоб из
  // корня монорепо через `..` не матчится.
  {
    from: path.join(NODE_MODULES, 'esbuild-wasm'),
    to: path.join(ROOT, '.runtime', 'esbuild-wasm'),
    files: [
      'package.json',
      'lib/main.js',
      'bin/esbuild',
      'wasm_exec_node.js',
      // wasm_exec_node.js требует ./wasm_exec (Go-загрузчик wasm)
      'wasm_exec.js',
      'esbuild.wasm',
    ],
  },
];

// Monaco раздаётся локально: редактор не должен зависеть от CDN в аудитории.
const MONACO = {
  from: path.join(NODE_MODULES, 'monaco-editor', 'min', 'vs'),
  to: path.join(ROOT, 'public', 'monaco', 'vs'),
  marker: '.codesage-version',
};

function syncMonacoVersion() {
  const packagePath = path.join(NODE_MODULES, 'monaco-editor', 'package.json');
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

    // `file` может быть вложенным (`lib/main.js`): создаём подкаталог на месте.
    fs.mkdirSync(path.dirname(target), { recursive: true });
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
