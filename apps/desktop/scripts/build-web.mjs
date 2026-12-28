/**
 * Подготовка ресурсов десктопной оболочки: веб-приложение + Node-сайдкар.
 *
 * Зачем отдельный скрипт: `cargo tauri build` упаковывает в ресурсы всё, что
 * лежит в `src-tauri/resources/`, а туда нужно положить самодостаточный сервер
 * приложения. Запускать `next start` из `apps/web/node_modules` нельзя — в pnpm
 * там симлинки на стор, которые не переживают упаковку. Поэтому веб собирается
 * в режиме `output: "standalone"` (`CODESAGE_DESKTOP=1` видит только этот
 * скрипт, сайт и Vercel собираются как раньше) и кладётся в ресурсы целиком:
 *
 *   resources/web/apps/web/server.js   — точка входа (`node server.js`)
 *   resources/web/apps/web/.next/…     — серверные чанки + статика
 *   resources/web/apps/web/public/…    — monaco, wasm-грамматики, картинки
 *   resources/web/node_modules/…       — только то, что реально требуется серверу
 *   resources/node/node.exe            — Node для сайдкара (если получилось скачать)
 *
 * Запуск (из корня репозитория):
 *   node apps/desktop/scripts/build-web.mjs            сборка веба + ресурсы + Node
 *   node apps/desktop/scripts/build-web.mjs --skip-build   взять готовый .next
 *   node apps/desktop/scripts/build-web.mjs --no-node      не качать Node (возьмём из PATH)
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(HERE, "..");
const WEB_DIR = path.resolve(DESKTOP_DIR, "../web");
const RESOURCES_DIR = path.join(DESKTOP_DIR, "src-tauri", "resources");
const WEB_RESOURCES = path.join(RESOURCES_DIR, "web");
const NODE_RESOURCES = path.join(RESOURCES_DIR, "node");

/** Ветка Node для сайдкара: та же, что в `engines` веб-пакета (`>=22`). */
const NODE_VERSION = "v22.20.0";
/** Зеркало то же, что у `apps/web/scripts/download-node-mirror.js`. */
const NODE_MIRROR = "https://npmmirror.com/mirrors/node/";
const NODE_BINARY = process.platform === "win32" ? "node.exe" : "node";

const args = new Set(process.argv.slice(2));
const skipBuild = args.has("--skip-build");
const skipNode = args.has("--no-node");

function fail(message) {
  console.error(`[desktop] ${message}`);
  process.exit(1);
}

/** Запуск внешней команды с наследованием вывода; падаем с понятным текстом. */
function run(command, commandArgs, options = {}) {
  // На Windows в оболочке нужен только `pnpm` (это .cmd-шим): для остальных
  // (`powershell`, `tar`) shell не нужен, а его `args` Node клеит без экранирования.
  const result =
    process.platform === "win32" && command === "pnpm"
      ? spawnSync(`${command} ${commandArgs.join(" ")}`, { stdio: "inherit", ...options, shell: true })
      : spawnSync(command, commandArgs, { stdio: "inherit", ...options, shell: false });
  if (result.status !== 0) {
    fail(`${command} ${commandArgs.join(" ")} завершился с кодом ${result.status ?? "?"}`);
  }
}

function sizeMb(target) {
  if (!fs.existsSync(target)) return 0;
  const stats = fs.statSync(target);
  if (stats.isFile()) return stats.size / 1024 / 1024;
  let total = 0;
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    total += sizeMb(path.join(target, entry.name));
  }
  return total;
}

function freshDir(target) {
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
}

/** 1. Сборка веба в standalone-режиме (флаг видят только десктопные сборки). */
function buildWeb() {
  if (skipBuild) {
    console.log("[desktop] --skip-build: берём готовый apps/web/.next/standalone");
    return;
  }
  console.log("[desktop] Собираем веб-приложение (CODESAGE_DESKTOP=1 → output: standalone)…");
  run("pnpm", ["run", "build"], {
    cwd: WEB_DIR,
    env: { ...process.env, CODESAGE_DESKTOP: "1" },
  });
}

/**
 * Плоский `node_modules` из pnpm-стора standalone-сборки.
 *
 * Next в pnpm-воркспейсе раскладывает standalone так: настоящие пакеты лежат в
 * `.pnpm/<name>@<ver>/node_modules/<name>`, а «входы» (`node_modules/<name>` и
 * `apps/web/node_modules/next`) — junctions на них, причём на Windows junction
 * хранит абсолютный путь. В установленном приложении (другой каталог) такой
 * junction указывает в никуда, а копирование с `dereference` ломает другое:
 * Node ищет зависимости пакета от его realpath, и после «разворачивания»
 * `next` перестаёт находить `styled-jsx` и `@swc/helpers` (в корне лежат
 * заглушки из одного `package.json`).
 *
 * Поэтому собираем обычный плоский `node_modules`, как у npm: каждый пакет из
 * `.pnpm` кладём в корень ресурсов. Если появятся конфликты версий, скрипт их
 * напечатает — это сигнал, что способ нужно пересмотреть (сейчас их нет).
 */
function flattenPnpmStore(standalone) {
  const store = path.join(standalone, "node_modules", ".pnpm");
  const target = path.join(WEB_RESOURCES, "node_modules");
  freshDir(target);

  /** name → версия, которую уже положили в корень. */
  const picked = new Map();
  const conflicts = [];

  const addPackage = (dir, name) => {
    const manifest = path.join(dir, "package.json");
    if (!fs.existsSync(manifest)) return;
    const version = JSON.parse(fs.readFileSync(manifest, "utf8")).version ?? "?";
    const known = picked.get(name);
    if (known === version) return;
    if (known) {
      conflicts.push(`${name}: ${known} и ${version}`);
      return;
    }
    picked.set(name, version);
    fs.cpSync(dir, path.join(target, name), { recursive: true, dereference: true });
  };

  // Внутри `node_modules` одного pnpm-пакета лежат сам пакет и его зависимости,
  // поэтому обход этого каталога даёт все нужные пары «имя → файлы».
  const scanPackages = (depsDir) => {
    if (!fs.existsSync(depsDir)) return;
    for (const entry of fs.readdirSync(depsDir)) {
      if (entry.startsWith(".")) continue;
      if (entry.startsWith("@")) {
        const scopeDir = path.join(depsDir, entry);
        for (const scoped of fs.readdirSync(scopeDir)) {
          addPackage(path.join(scopeDir, scoped), `${entry}/${scoped}`);
        }
      } else {
        addPackage(path.join(depsDir, entry), entry);
      }
    }
  };

  for (const entry of fs.readdirSync(store)) {
    if (entry.startsWith(".")) continue;
    if (entry === "node_modules") {
      scanPackages(path.join(store, entry));
      continue;
    }
    scanPackages(path.join(store, entry, "node_modules"));
  }

  if (conflicts.length > 0) {
    console.warn(
      `[desktop] Конфликты версий при уплощении node_modules (взята первая):\n  ${conflicts.join("\n  ")}`,
    );
  }
  console.log(`[desktop] Плоский node_modules: ${picked.size} пакетов`);
}

/** 2. Перенос standalone-сервера и его статики в ресурсы Tauri. */
function copyWebResources() {
  const standalone = path.join(WEB_DIR, ".next", "standalone");
  if (!fs.existsSync(standalone)) {
    fail("нет apps/web/.next/standalone — сначала собери веб (без --skip-build)");
  }

  freshDir(WEB_RESOURCES);

  // `node_modules` из standalone не копируем: в pnpm-воркспейсе это дерево
  // junctions в `.pnpm` (см. `flattenPnpmStore`). Всё остальное — как есть:
  // `.next` (вместе с трассированными `.next/node_modules`), `.runtime`, `public`.
  const skipped = new Set([
    path.join(standalone, "node_modules"),
    path.join(standalone, "apps", "web", "node_modules"),
  ]);
  fs.cpSync(standalone, WEB_RESOURCES, {
    recursive: true,
    dereference: true,
    filter: (source) => !skipped.has(source),
  });
  flattenPnpmStore(standalone);

  // Корень трассировки — корень монорепо, поэтому server.js лежит в apps/web.
  // Если сборка когда-нибудь поменяет раскладку, ищем server.js по факту.
  const appRoot = fs.existsSync(path.join(WEB_RESOURCES, "apps", "web", "server.js"))
    ? path.join(WEB_RESOURCES, "apps", "web")
    : WEB_RESOURCES;
  if (!fs.existsSync(path.join(appRoot, "server.js"))) {
    fail("в standalone-сборке нет server.js — проверь output: standalone в next.config.ts");
  }

  // Next не кладёт в standalone клиентскую статику и остальной public:
  // без них окно открыло бы страницу без стилей, шрифтов и Monaco.
  const staticDir = path.join(WEB_DIR, ".next", "static");
  if (!fs.existsSync(staticDir)) fail("нет apps/web/.next/static");
  fs.cpSync(staticDir, path.join(appRoot, ".next", "static"), { recursive: true, force: true });

  const publicDir = path.join(WEB_DIR, "public");
  if (fs.existsSync(publicDir)) {
    fs.cpSync(publicDir, path.join(appRoot, "public"), { recursive: true, force: true });
  } else {
    console.warn("[desktop] apps/web/public не найден: окно останется без картинок и Monaco");
  }

  console.log(`[desktop] Ресурсы веба: ${path.relative(process.cwd(), WEB_RESOURCES)} (${sizeMb(WEB_RESOURCES).toFixed(1)} МБ)`);
}

/** Имя архива Node для текущей платформы. */
function nodeArchiveName() {
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  if (process.platform === "win32") return `node-${NODE_VERSION}-win-${arch}.zip`;
  if (process.platform === "darwin") return `node-${NODE_VERSION}-darwin-${arch}.tar.gz`;
  return `node-${NODE_VERSION}-linux-${arch}.tar.gz`;
}

/** 3. Node для сайдкара: скачиваем один раз, потом берём из ресурсов. */
async function prepareNode() {
  const target = path.join(NODE_RESOURCES, NODE_BINARY);
  if (fs.existsSync(target)) {
    console.log(`[desktop] Node для сайдкара уже готов: ${NODE_VERSION} (${sizeMb(target).toFixed(1)} МБ)`);
    return;
  }
  if (skipNode) {
    console.warn("[desktop] --no-node: Node не скачиваем, приложение возьмёт node из PATH/CODESAGE_NODE");
    return;
  }

  const archive = nodeArchiveName();
  const url = `${NODE_MIRROR}${NODE_VERSION}/${archive}`;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "codesage-node-"));
  const archivePath = path.join(tempDir, archive);

  console.log(`[desktop] Качаем Node ${NODE_VERSION}: ${url}`);
  const response = await fetch(url);
  if (!response.ok) fail(`не скачался ${url}: HTTP ${response.status} (можно собрать с --no-node)`);
  fs.writeFileSync(archivePath, Buffer.from(await response.arrayBuffer()));

  console.log(`[desktop] Распаковываем ${archive}…`);
  if (archive.endsWith(".zip")) {
    run("powershell", [
      "-NoProfile",
      "-Command",
      `Expand-Archive -LiteralPath '${archivePath}' -DestinationPath '${tempDir}' -Force`,
    ]);
  } else {
    run("tar", ["-xzf", archivePath, "-C", tempDir]);
  }

  const unpacked = path.join(tempDir, archive.replace(/\.(zip|tar\.gz)$/, ""));
  const binary = fs.existsSync(path.join(unpacked, NODE_BINARY))
    ? path.join(unpacked, NODE_BINARY)
    : path.join(unpacked, "bin", NODE_BINARY);
  if (!fs.existsSync(binary)) fail(`в архиве Node нет ${NODE_BINARY}`);

  freshDir(NODE_RESOURCES);
  fs.copyFileSync(binary, target);
  if (process.platform !== "win32") fs.chmodSync(target, 0o755);
  fs.rmSync(tempDir, { recursive: true, force: true });

  console.log(`[desktop] Node для сайдкара: ${path.relative(process.cwd(), target)} (${sizeMb(target).toFixed(1)} МБ)`);
}

await (async () => {
  buildWeb();
  copyWebResources();
  await prepareNode();
  console.log("[desktop] Готово: ресурсы лежат в apps/desktop/src-tauri/resources");
})();

