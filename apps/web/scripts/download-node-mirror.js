/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');
const https = require('https');

// Зеркало (можно заменить на российское, например, mirror.yandex.ru или gitverse)
const MIRROR_URL = 'https://npmmirror.com/mirrors/node/';
const NODE_VERSION = 'v20.11.0'; // LTS версия

const platform = process.platform; // win32, darwin, linux
const arch = process.arch; // x64, arm64

// Определяем имя файла в зависимости от ОС
let filename = '';
if (platform === 'win32') filename = `node-${NODE_VERSION}-win-${arch}.zip`;
else if (platform === 'darwin') filename = `node-${NODE_VERSION}-darwin-${arch}.tar.gz`;
else filename = `node-${NODE_VERSION}-linux-${arch}.tar.gz`;

const url = `${MIRROR_URL}${NODE_VERSION}/${filename}`;
const destDir = path.resolve(__dirname, '../desktop-binaries');
const destFile = path.join(destDir, filename);

if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });

console.log(`[Download] Качаем Node.js из зеркала: ${url}`);

https.get(url, (response) => {
  if (response.statusCode === 302 || response.statusCode === 301) {
    // Если редирект
    https.get(response.headers.location, (res) => {
      const file = fs.createWriteStream(destFile);
      res.pipe(file);
      file.on('finish', () => {
        file.close();
        console.log(`✅ Скачано: ${destFile}`);
      });
    });
  } else {
    const file = fs.createWriteStream(destFile);
    response.pipe(file);
    file.on('finish', () => {
      file.close();
      console.log(`✅ Скачано: ${destFile}`);
    });
  }
}).on('error', (err) => {
  console.error(`❌ Ошибка скачивания: ${err.message}`);
});