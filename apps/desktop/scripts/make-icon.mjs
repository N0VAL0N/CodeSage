/**
 * Исходная иконка десктопного приложения (1024×1024 PNG).
 *
 * Рисуем сами, без дизайн-исходников и без npm-зависимостей: буфер RGBA
 * заполняется по расстоянию до отрезков (SDF), PNG кодируется через `zlib`.
 * Дальше `cargo tauri icon` нарезает из этого файла все размеры, `.ico` и
 * `.icns` — поэтому в репозитории лежат готовые иконки, а этот скрипт нужен
 * только чтобы перегенерировать их после смены знака.
 *
 * Запуск: node apps/desktop/scripts/make-icon.mjs
 *   (добавь --icons, чтобы сразу вызвать `cargo tauri icon`)
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC_TAURI = path.resolve(HERE, "../src-tauri");
const ICONS_DIR = path.join(SRC_TAURI, "icons");
const SOURCE_PNG = path.join(ICONS_DIR, "source.png");

const SIZE = 1024;
/** Скругление фона — как у системных иконок (1024 × 0.19). */
const RADIUS = 196;
/** Полутона на границах: 1 пиксель сглаживания. */
const AA = 1.2;

/** Брендовые цвета лендинга (--lp-brand*). */
const BG_TOP = [11, 18, 32];
const BG_BOTTOM = [15, 23, 42];
const MARK_TOP = [56, 189, 248];
const MARK_BOTTOM = [47, 129, 247];

function clamp01(value) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function mix(a, b, t) {
  const k = clamp01(t);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Покрытие пикселя формой: 1 внутри, 0 снаружи, полутон на границе. */
function coverage(distance) {
  return clamp01(0.5 - distance / AA);
}

/** Расстояние до скруглённого прямоугольника (фон). */
function roundedRectDistance(x, y) {
  const half = SIZE / 2;
  const inner = half - RADIUS;
  const dx = Math.abs(x - half) - inner;
  const dy = Math.abs(y - half) - inner;
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  return outside + Math.min(Math.max(dx, dy), 0) - RADIUS;
}

/** Расстояние до отрезка с толщиной (штрих знака). */
function segmentDistance(x, y, [x1, y1], [x2, y2], thickness) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const lengthSquared = vx * vx + vy * vy;
  const t = clamp01(((x - x1) * vx + (y - y1) * vy) / lengthSquared);
  const px = x1 + vx * t;
  const py = y1 + vy * t;
  return Math.hypot(x - px, y - py) - thickness;
}

/**
 * Знак `</>`: два шеврона и косая черта. Координаты заданы в долях от 1024,
 * толщина штриха одна у всех элементов — чтобы знак читался и в 16×16.
 */
const STROKE = 46;
const MARK = [
  // левый шеврон
  { from: [0.40, 0.30], to: [0.20, 0.5] },
  { from: [0.20, 0.5], to: [0.40, 0.70] },
  // правая косая черта
  { from: [0.565, 0.27], to: [0.435, 0.73] },
  // правый шеврон
  { from: [0.60, 0.30], to: [0.80, 0.5] },
  { from: [0.80, 0.5], to: [0.60, 0.70] },
].map(({ from, to }) => ({
  from: [from[0] * SIZE, from[1] * SIZE],
  to: [to[0] * SIZE, to[1] * SIZE],
}));


function render() {
  const pixels = Buffer.alloc(SIZE * SIZE * 4);

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const cx = x + 0.5;
      const cy = y + 0.5;
      const bgCoverage = coverage(roundedRectDistance(cx, cy));
      if (bgCoverage <= 0) continue;

      // Фон: вертикальный градиент с лёгким диагональным сдвигом.
      const bg = mix(BG_TOP, BG_BOTTOM, (y + x * 0.25) / (SIZE * 1.25));

      // Знак: минимальное расстояние по всем штрихам.
      let distance = Infinity;
      for (const segment of MARK) {
        distance = Math.min(distance, segmentDistance(cx, cy, segment.from, segment.to, STROKE));
      }
      const markCoverage = coverage(distance);
      const mark = mix(MARK_TOP, MARK_BOTTOM, y / SIZE);
      const color = mix(bg, mark, markCoverage);

      const offset = (y * SIZE + x) * 4;
      pixels[offset] = Math.round(color[0]);
      pixels[offset + 1] = Math.round(color[1]);
      pixels[offset + 2] = Math.round(color[2]);
      pixels[offset + 3] = Math.round(bgCoverage * 255);
    }
  }

  return pixels;
}

/** CRC32 для чанков PNG (таблица считается один раз). */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1) {
    crc = CRC_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header[8] = 8; // бит на канал
  header[9] = 6; // RGBA
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  // Каждая строка — фильтр 0 (None) и сами пиксели.
  const stride = SIZE * 4;
  const raw = Buffer.alloc((stride + 1) * SIZE);
  for (let y = 0; y < SIZE; y += 1) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

fs.mkdirSync(ICONS_DIR, { recursive: true });
fs.writeFileSync(SOURCE_PNG, encodePng(render()));
console.log(`[icon] ${path.relative(process.cwd(), SOURCE_PNG)} (${SIZE}×${SIZE})`);

if (process.argv.includes("--icons")) {
  const result = spawnSync("cargo", ["tauri", "icon", SOURCE_PNG], {
    cwd: SRC_TAURI,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  // `tauri icon` всегда делает и мобильные размеры: десктопной оболочке они не
  // нужны, поэтому убираем, чтобы в репозитории не копился мусор.
  if ((result.status ?? 1) === 0) {
    for (const mobile of ["android", "ios"]) {
      fs.rmSync(path.join(ICONS_DIR, mobile), { recursive: true, force: true });
    }
  }
  process.exit(result.status ?? 1);
}
