import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Генерируемые ассеты (scripts/sync-wasm.js), не исходники.
    "public/wasm/**",
    "public/esbuild/**",
    "public/monaco/**",
    // Временная папка с исходником нового лендинга: не часть приложения.
    "codesage-site/**",
  ]),
]);

export default eslintConfig;
