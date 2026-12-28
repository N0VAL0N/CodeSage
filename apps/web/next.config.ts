import path from "node:path";
import type { NextConfig } from "next";

/**
 * Корень монорепо. Трассировка серверных функций идёт от него, иначе на Vercel
 * в бандл не попадают файлы из `packages/content` и корневого `node_modules`
 * (при pnpm зависимости лежат в `node_modules/.pnpm` на уровне воркспейса).
 */
const MONOREPO_ROOT = path.join(__dirname, "../..");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  outputFileTracingRoot: MONOREPO_ROOT,

  // Десктопная оболочка (`apps/desktop`) поднимает это же приложение как
  // сайдкар: `next start` из упакованного архива не запустить (в `node_modules`
  // pnpm одни симлинки), поэтому `apps/desktop/scripts/build-web.mjs` собирает
  // сервер в режиме standalone и кладёт `.next/standalone` в ресурсы Tauri.
  // Сайт и Vercel этот флаг не видят: без `CODESAGE_DESKTOP=1` сборка прежняя.
  ...(process.env.CODESAGE_DESKTOP ? { output: "standalone" as const } : {}),

  // Контент — отдельный workspace-пакет (@codesage/content) с исходниками TypeScript:
  // Next компилирует его как часть приложения, без отдельной сборки.
  transpilePackages: ["@codesage/content"],

  // esbuild-wasm на сервере запускает свой wasm-загрузчик через Node, а не
  // бандлится в функцию: бандлер ломает относительный путь к bin/esbuild.
  serverExternalPackages: ["esbuild-wasm"],

  // Грамматики tree-sitter читаются с диска (public/wasm), поэтому их надо
  // протащить в serverless-бандл: иначе на Vercel анализ не разберёт ни один файл.
  // Скрытые тесты сдачи исполняются esbuild-wasm: `esbuild.wasm` и
  // `wasm_exec_node.js` пакет читает из своего каталога в рантайме, трассировщик
  // эти пути не видит. Поэтому sync-wasm.js кладёт копию пакета в
  // `apps/web/.runtime/esbuild-wasm` (внутри проекта — глоб из `..` в
  // outputFileTracingIncludes не матчится), и она уезжает в бандл целиком.
  outputFileTracingIncludes: {
    "/api/**": ["./public/wasm/**"],
    "/api/assignments/**": ["./.runtime/esbuild-wasm/**"],
  },

  // Старая техническая страница жила по адресу /playground. Ссылки в закладках
  // продолжают работать: постоянный редирект ведёт в настоящий воркспейс.
  // /app был страницей «Маршрут»: её убрали, закладки ведут на главный экран.
  async redirects() {
    return [
      { source: "/playground", destination: "/project", permanent: true },
      { source: "/app", destination: "/home", permanent: true },
    ];
  },

  turbopack: {
    resolveAlias: {
      // Заставляем Turbopack игнорировать Node.js модули, которые тянет memfs
      "node:buffer": { browser: "./empty.ts" },
      "node:path": { browser: "./empty.ts" },
      "node:events": { browser: "./empty.ts" },
      "node:stream": { browser: "./empty.ts" },
      "node:url": { browser: "./empty.ts" },
      "node:util": { browser: "./empty.ts" },
      // Парсер грузит грамматики с диска только в Node (в браузере — fetch),
      // но импорт всё равно должен резолвиться при сборке клиента.
      "node:fs": { browser: "./empty.ts" },
      "node:fs/promises": { browser: "./empty.ts" },
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
      "*.wasm": {
        loaders: [],
        as: "*.wasm",
      },
    },
  },
};

export default nextConfig;