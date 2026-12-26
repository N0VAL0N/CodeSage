import type { ProjectFile } from "@/lib/client/project-files";

/**
 * Шаблоны нового проекта. Это обычные исходники: сервер собирает из них
 * скелет тем же `/api/project/analyze`, что и при импорте. Никакого отдельного
 * API «создать проект» нет — проект с нуля не должен обходить маскер и политику.
 */

export type ProjectTemplateId =
  | "react-ts"
  | "vanilla-ts"
  | "vanilla-js"
  | "html"
  | "python";

export interface ProjectTemplate {
  id: ProjectTemplateId;
  title: string;
  description: string;
  stack: "React + TypeScript" | "TypeScript" | "JavaScript" | "HTML" | "Python";
}

export const PROJECT_TEMPLATES: readonly ProjectTemplate[] = [
  {
    id: "react-ts",
    title: "React + TypeScript",
    description: "Компонент, счётчик и предпросмотр в браузере",
    stack: "React + TypeScript",
  },
  {
    id: "vanilla-ts",
    title: "TypeScript",
    description: "Точка входа на DOM без фреймворка",
    stack: "TypeScript",
  },
  {
    id: "vanilla-js",
    title: "JavaScript",
    description: "Минимальный проект на чистом JS",
    stack: "JavaScript",
  },
  {
    id: "html",
    title: "HTML + CSS",
    description: "Чистая страница без сборки и фреймворков",
    stack: "HTML",
  },
  {
    id: "python",
    title: "Python",
    description: "Скрипт с запуском в браузере через Pyodide",
    stack: "Python",
  },
];

export interface TemplateProject {
  files: ProjectFile[];
  policyMd: string;
}

const MAX_NAME = 60;

/** Имя попадает в код и в JSX, поэтому вырезаем управляющие символы и угловые скобки. */
export function normalizeProjectName(raw: string): string {
  const clean = raw.replace(/[<>{}\u0000-\u001f]/g, "").trim().slice(0, MAX_NAME);
  return clean.length > 0 ? clean : "Мой проект";
}

function policyFor(name: string): string {
  return [
    "# Политика проекта",
    "",
    `- Проект «${name}»: small steps, сначала читаем код, потом правим.`,
    "- Секреты и персональные данные не покидают устройство.",
    "- Новые зависимости добавляем только с объяснением и проверкой лицензии.",
  ].join("\n");
}

function reactTemplate(name: string): ProjectFile[] {
  return [
    {
      path: "src/main.tsx",
      content: `import React from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import App from "./App";

const container = document.getElementById("root");
if (container) {
  createRoot(container).render(<App />);
}
`,
    },
    {
      path: "src/styles.css",
      content: `:root {
  color-scheme: light;
  font-family: system-ui, sans-serif;
}

body {
  margin: 0;
  background: #f7f7f8;
}

button {
  font: inherit;
}
`,
    },
    {
      path: "src/App.tsx",
      content: `import React from "react";
import { Counter } from "./components/Counter";

export const APP_NAME = ${JSON.stringify(name)};

export default function App() {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 720, margin: "0 auto", padding: 24 }}>
      <h1 style={{ margin: 0, fontSize: 24 }}>{APP_NAME}</h1>
      <p style={{ color: "#555", lineHeight: 1.6 }}>
        Это стартовый проект CodeSage. Попроси агента добавить форму, список или тест.
      </p>
      <Counter />
    </main>
  );
}
`,
    },
    {
      path: "src/components/Counter.tsx",
      content: `import React, { useState } from "react";

export function Counter() {
  const [value, setValue] = useState(0);

  return (
    <button
      type="button"
      onClick={() => setValue((current) => current + 1)}
      style={{ padding: "10px 16px", borderRadius: 10, border: "1px solid #ccc", cursor: "pointer" }}
    >
      Нажатий: {value}
    </button>
  );
}
`,
    },
    {
      path: "src/lib/format.ts",
      content: `export function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}
`,
    },
  ];
}

function vanillaTemplate(name: string, typescript: boolean): ProjectFile[] {
  const path = typescript ? "src/main.ts" : "src/main.js";
  const stateType = typescript ? ": number" : "";
  const counterRef = typescript
    ? "const counter = document.querySelector<HTMLButtonElement>(\"#counter\");"
    : "const counter = document.querySelector(\"#counter\");";
  const buttonLine = typescript
    ? "  const button = event.currentTarget as HTMLButtonElement;"
    : "  const button = event.currentTarget;";

  return [
    {
      path,
      content: `const appName = ${JSON.stringify(name)};
let count${stateType} = 0;

document.title = appName;
const root = document.getElementById("root");

if (root) {
  root.innerHTML = \`
    <main style="font-family: system-ui, sans-serif; max-width: 720px; margin: 0 auto; padding: 24px;">
      <h1 style="margin: 0; font-size: 24px;">\${appName}</h1>
      <p style="color: #555; line-height: 1.6;">Стартовый проект CodeSage на ${typescript ? "TypeScript" : "JavaScript"}.</p>
      <button id="counter" style="padding: 10px 16px; border-radius: 10px; border: 1px solid #ccc; cursor: pointer;">
        Нажатий: 0
      </button>
    </main>
  \`;
}

${counterRef}
counter?.addEventListener("click", (${typescript ? `event: Event` : "event"}) => {
  count += 1;
${buttonLine}
  if (button) button.textContent = \`Нажатий: \${count}\`;
});
`,
    },
  ];
}

function htmlTemplate(name: string): ProjectFile[] {
  return [
    {
      path: "index.html",
      content: `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
    <link rel="stylesheet" href="./styles.css" />
  </head>
  <body>
    <main class="page">
      <h1>${name}</h1>
      <p>Чистая HTML-страница без сборки. Попроси агента добавить секции, формы или стили.</p>
    </main>
  </body>
</html>
`,
    },
    {
      path: "styles.css",
      content: `:root {
  color-scheme: light;
  font-family: system-ui, sans-serif;
}

body {
  margin: 0;
  background: #f7f7f8;
  color: #111;
}

.page {
  max-width: 720px;
  margin: 0 auto;
  padding: 48px 24px;
}

h1 {
  margin: 0 0 12px;
  font-size: 32px;
}

p {
  line-height: 1.6;
  color: #555;
}
`,
    },
  ];
}

function pythonTemplate(name: string): ProjectFile[] {
  return [
    {
      path: "src/main.py",
      content: `def greet(name: str) -> str:
    return f"Привет, {name}!"


if __name__ == "__main__":
    print(greet(${JSON.stringify(name)}))
`,
    },
  ];
}

export function buildTemplateProject(id: ProjectTemplateId, rawName: string): TemplateProject {
  const name = normalizeProjectName(rawName);

  let files: ProjectFile[];
  if (id === "react-ts") files = reactTemplate(name);
  else if (id === "vanilla-ts") files = vanillaTemplate(name, true);
  else if (id === "vanilla-js") files = vanillaTemplate(name, false);
  else if (id === "html") files = htmlTemplate(name);
  else files = pythonTemplate(name);

  return { files, policyMd: policyFor(name) };
}
