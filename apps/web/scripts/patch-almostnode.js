/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');

/** В pnpm-монорепо node_modules может лежать на уровень выше apps/web. */
function findNodeModules(start, marker = 'almostnode') {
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

const filePath = path.join(
  findNodeModules(path.resolve(__dirname, '..')),
  'almostnode',
  'dist',
  'index.mjs',
);

if (fs.existsSync(filePath)) {
  let content = fs.readFileSync(filePath, 'utf8');
  
  // Ищем проблемную строку и добавляем turbopackIgnore
  if (!content.includes('turbopackIgnore')) {
    content = content.replace(
      'new URL(\n        /* @vite-ignore */\n        "/assets/runtime-worker-D6Dmsis4.js",\n        import.meta.url\n      )',
      'new URL(\n        /* @vite-ignore */\n        /* turbopackIgnore: true */\n        "/assets/runtime-worker-D6Dmsis4.js",\n        import.meta.url\n      )'
    );
    fs.writeFileSync(filePath, content);
    console.log('✅ almostnode успешно пропатчен для Turbopack!');
  }
}