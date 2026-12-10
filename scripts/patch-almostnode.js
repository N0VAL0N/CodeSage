/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');

const filePath = path.resolve(__dirname, '../node_modules/almostnode/dist/index.mjs');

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