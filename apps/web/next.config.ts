import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,

  // Контент — отдельный workspace-пакет (@codesage/content) с исходниками TypeScript:
  // Next компилирует его как часть приложения, без отдельной сборки.
  transpilePackages: ["@codesage/content"],

  // esbuild-wasm на сервере запускает свой wasm-загрузчик через Node, а не
  // бандлится в функцию: бандлер ломает относительный путь к bin/esbuild.
  serverExternalPackages: ["esbuild-wasm"],

  // Грамматики tree-sitter читаются с диска (public/wasm), поэтому их надо
  // протащить в serverless-бандл: иначе на Vercel анализ не разберёт ни один файл.
  // Скрытые тесты сдачи исполняются esbuild-wasm — его файлы нужны роуту
  // `/api/assignments/*` в рантайме, а не только на этапе сборки.
  outputFileTracingIncludes: {
    "/api/**": ["./public/wasm/**"],
    "/api/assignments/**": [
      "./node_modules/esbuild-wasm/lib/**",
      "./node_modules/esbuild-wasm/bin/**",
      "./node_modules/esbuild-wasm/wasm_exec_node.js",
      "./node_modules/esbuild-wasm/esbuild.wasm",
    ],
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