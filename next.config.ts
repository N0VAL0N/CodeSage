import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,

  // Грамматики tree-sitter читаются с диска (public/wasm), поэтому их надо
  // протащить в serverless-бандл: иначе на Vercel анализ не разберёт ни один файл.
  outputFileTracingIncludes: {
    "/api/**": ["./public/wasm/**"],
  },

  // Старая техническая страница жила по адресу /playground. Ссылки в закладках
  // продолжают работать: постоянный редирект ведёт в настоящий воркспейс.
  async redirects() {
    return [{ source: "/playground", destination: "/project", permanent: true }];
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