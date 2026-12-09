import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Нативные аддоны и WASM-фолбэк нельзя бандлить в ESM-чанки:
  // грузим их через Node.js require из route handler'ов.
  serverExternalPackages: ["oxc-parser", "better-sqlite3"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
