import type { ProjectFile } from "@/lib/client/project-files";

import { apkTemplate, emptyTemplate, tgBotAppTemplate, tgBotChatTemplate } from "./project-templates-apps";
import { STARTER_STYLES } from "./project-template-styles";

export { STARTER_STYLES };

/**
 * Шаблоны нового проекта. Это обычные исходники: сервер собирает из них
 * скелет тем же `/api/project/analyze`, что и при импорте. Никакого отдельного
 * API «создать проект» нет — проект с нуля не должен обходить маскер и политику.
 */

export type ProjectTemplateId =
  | "react-ts"
  | "landing"
  | "vanilla-ts"
  | "vanilla-js"
  | "html"
  | "python"
  | "empty"
  | "tg-bot-chat"
  | "tg-bot-app"
  | "apk";

export interface ProjectTemplate {
  id: ProjectTemplateId;
  title: string;
  description: string;
  stack:
    | "React + TypeScript"
    | "TypeScript"
    | "JavaScript"
    | "HTML"
    | "Python"
    | "Node.js"
    | "Telegram"
    | "Android"
    | "Пустой";
}

export const PROJECT_TEMPLATES: readonly ProjectTemplate[] = [
  {
    id: "react-ts",
    title: "React + TypeScript",
    description: "Компонент, счётчик и предпросмотр в браузере",
    stack: "React + TypeScript",
  },
  {
    id: "landing",
    title: "Лендинг",
    description: "Hero, карточки, шаги, FAQ и адаптивность на React + TypeScript",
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
  {
    id: "empty",
    title: "Пустой",
    description: "Только README: файлы появятся из чата и проводника",
    stack: "Пустой",
  },
  {
    id: "tg-bot-chat",
    title: "ТГ-бот: чат",
    description: "Node.js + grammY: отвечает на сообщения, тесты в CI",
    stack: "Node.js",
  },
  {
    id: "tg-bot-app",
    title: "ТГ-бот: мини-приложение",
    description: "Mini App для Telegram и публикация на GitHub Pages",
    stack: "Telegram",
  },
  {
    id: "apk",
    title: "APK (Android)",
    description: "Capacitor-обёртка и сборка APK в GitHub Actions",
    stack: "Android",
  },
];

export interface TemplateProject {
  files: ProjectFile[];
  policyMd: string;
}

const MAX_NAME = 60;

/** Дополнение к дизайн-системе для шаблона «Лендинг»: орб, шаги, CTA. */
const LANDING_STYLES = `
.nav { display: flex; align-items: center; gap: 20px; font-size: 14px; color: var(--muted); }
.nav a:hover { color: var(--text); }

.hero-visual {
  position: relative;
  padding: 24px;
  border: 1px solid var(--border);
  border-radius: 24px;
  background: var(--surface);
  box-shadow: var(--shadow);
  overflow: hidden;
}
.orb {
  height: 220px;
  border-radius: 20px;
  background:
    radial-gradient(circle at 30% 30%, var(--accent), transparent 60%),
    radial-gradient(circle at 75% 65%, var(--accent-2), transparent 55%),
    var(--surface-2);
  animation: orb-float 9s ease-in-out infinite;
}
.badge-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.badge {
  padding: 6px 10px;
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--muted);
  font-size: 12px;
}

.steps {
  display: grid;
  gap: 18px;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  counter-reset: step;
}
.step {
  padding: 20px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
}
.step::before {
  counter-increment: step;
  content: "0" counter(step);
  display: block;
  margin-bottom: 10px;
  color: var(--accent);
  font: 700 12px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: 0.12em;
}
.step h3 { margin: 0 0 6px; font-size: 1.05rem; }
.step p { margin: 0; }

.cta {
  padding: clamp(28px, 5vw, 52px);
  border-radius: 24px;
  background: linear-gradient(120deg, var(--accent), var(--accent-2));
  color: #ffffff;
}
.cta h2 { margin: 0 0 8px; font-size: clamp(1.5rem, 3vw, 2.25rem); }
.cta p { margin: 0 0 20px; opacity: 0.92; }
.cta .btn { background: #ffffff; color: #111827; }

@keyframes orb-float {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-8px); }
}
`;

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
      content: STARTER_STYLES,
    },
    {
      path: "src/App.tsx",
      content: `import React from "react";
import { Counter } from "./components/Counter";

export const APP_NAME = ${JSON.stringify(name)};

const highlights = [
  { title: "React + TypeScript", text: "Компоненты, типы и сборка в браузере уже работают." },
  { title: "Дизайн-токены", text: "Цвета, радиусы и тени лежат в src/styles.css — меняй под задачу." },
  { title: "Агент рядом", text: "Попроси добавить форму, список или секцию — агент применит патч." },
];

export default function App() {
  return (
    <>
      <header className="topbar">
        <div className="container topbar-inner">
          <span className="brand">{APP_NAME}</span>
          <span className="eyebrow">CodeSage</span>
        </div>
      </header>
      <main className="container">
        <section className="hero">
          <span className="eyebrow">Стартовый проект</span>
          <h1>
            {APP_NAME}: <span>основа для интерфейса</span>
          </h1>
          <p>
            Это стартовый проект CodeSage с готовыми дизайн-токенами и адаптивной сеткой.
            Попроси агента добавить форму, список или новую секцию.
          </p>
          <div className="actions">
            <Counter />
          </div>
        </section>
        <section className="section-tight">
          <div className="grid">
            {highlights.map((item) => (
              <article key={item.title} className="card reveal">
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
        </section>
      </main>
    </>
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
    <button type="button" className="btn btn-accent" onClick={() => setValue((current) => current + 1)}>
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
      content: `import "./styles.css";

const appName = ${JSON.stringify(name)};
let count${stateType} = 0;

document.title = appName;
const root = document.getElementById("root");

if (root) {
  root.innerHTML = \`
    <header class="topbar">
      <div class="container topbar-inner">
        <span class="brand">\${appName}</span>
        <span class="eyebrow">CodeSage</span>
      </div>
    </header>
    <main class="container">
      <section class="hero">
        <span class="eyebrow">Стартовый проект</span>
        <h1>\${appName}: <span>основа для интерфейса</span></h1>
        <p>Стартовый проект CodeSage на ${typescript ? "TypeScript" : "JavaScript"} с готовыми стилями и сеткой.</p>
        <div class="actions">
          <button id="counter" class="btn btn-accent">Нажатий: 0</button>
        </div>
      </section>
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
    {
      path: "src/styles.css",
      content: STARTER_STYLES,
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
    <header class="topbar">
      <div class="container topbar-inner">
        <span class="brand">${name}</span>
        <span class="eyebrow">CodeSage</span>
      </div>
    </header>
    <main class="container">
      <section class="hero">
        <span class="eyebrow">Стартовый проект</span>
        <h1>${name}: <span>основа для интерфейса</span></h1>
        <p>Чистая HTML-страница с готовыми дизайн-токенами: секции, карточки и кнопки уже стилизованы.</p>
        <div class="actions">
          <a class="btn btn-accent" href="#features">Смотреть секции</a>
          <a class="btn btn-ghost" href="#faq">Вопросы</a>
        </div>
      </section>
      <section class="section-tight" id="features">
        <div class="grid">
          <article class="card reveal">
            <h3>Токены</h3>
            <p>Цвета, тени и радиусы меняются в :root.</p>
          </article>
          <article class="card reveal">
            <h3>Сетка</h3>
            <p>Карточки сами перестраиваются под ширину экрана.</p>
          </article>
          <article class="card reveal">
            <h3>Тёмная тема</h3>
            <p>Автоматически включается по prefers-color-scheme.</p>
          </article>
        </div>
      </section>
      <section class="section-tight" id="faq">
        <div class="faq">
          <details>
            <summary>Как добавить секцию?</summary>
            <p>Скопируй &lt;section&gt; с классом section и попроси агента наполнить её.</p>
          </details>
          <details>
            <summary>Где стили?</summary>
            <p>Все токены и классы лежат в styles.css рядом с index.html.</p>
          </details>
        </div>
      </section>
    </main>
    <footer class="footer"><div class="container">${name} · стартовый проект CodeSage</div></footer>
  </body>
</html>
`,
    },
    {
      path: "styles.css",
      content: STARTER_STYLES,
    },
  ];
}

function landingTemplate(name: string): ProjectFile[] {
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
      content: `${STARTER_STYLES}\\n${LANDING_STYLES}`,
    },
    {
      path: "src/App.tsx",
      content: `import React from "react";

export const APP_NAME = ${JSON.stringify(name)};

const features = [
  { title: "Понятная структура", text: "Hero, карточки, шаги, FAQ и футер — секции уже собраны и адаптивны." },
  { title: "Дизайн-токены", text: "Цвета, тени и радиусы лежат в src/styles.css: меняй тему в одном месте." },
  { title: "Плавные детали", text: "Hover-состояния, появление блоков и лёгкое свечение без тяжёлых зависимостей." },
];

const steps = [
  { title: "Опиши задачу", text: "Название, аудитория и что важно показать на первом экране." },
  { title: "Дополни секции", text: "Попроси агента добавить тарифы, отзывы или форму — он расширит готовую основу." },
  { title: "Проверь превью", text: "Собери проект и посмотри результат на десктопе и мобильном." },
];

const faq = [
  { q: "Как поменять палитру?", a: "Измени значения переменных в :root внутри src/styles.css." },
  { q: "Где тексты страницы?", a: "Заголовки и блоки лежат в массивах в начале src/App.tsx." },
  { q: "Это адаптивно?", a: "Да: сетка и hero перестраиваются на экранах до 900px." },
];

export default function App() {
  return (
    <>
      <header className="topbar">
        <div className="container topbar-inner">
          <span className="brand">{APP_NAME}</span>
          <nav className="nav" aria-label="Основная навигация">
            <a href="#features">Возможности</a>
            <a href="#how">Как это работает</a>
            <a href="#faq">Вопросы</a>
          </nav>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="container hero-inner">
            <div>
              <span className="eyebrow">Стартовый лендинг</span>
              <h1>
                {APP_NAME}: <span>страница, которую приятно показать</span>
              </h1>
              <p>
                Готовая основа для лендинга: hero с акцентом, карточки возможностей, шаги, FAQ и
                адаптивная сетка. Расширяй секции вместе с агентом.
              </p>
              <div className="actions">
                <a className="btn btn-accent" href="#features">Возможности</a>
                <a className="btn btn-ghost" href="#how">Как это работает</a>
              </div>
            </div>
            <div className="hero-visual" aria-hidden="true">
              <div className="orb" />
              <div className="badge-row">
                <span className="badge">Дизайн-токены</span>
                <span className="badge">Адаптивность</span>
                <span className="badge">Тёмная тема</span>
              </div>
            </div>
          </div>
        </section>

        <section className="section-tight" id="features">
          <div className="container">
            <span className="eyebrow">Возможности</span>
            <h2>Всё для аккуратного первого экрана</h2>
            <div className="grid">
              {features.map((item) => (
                <article key={item.title} className="card reveal">
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="section-tight" id="how">
          <div className="container">
            <span className="eyebrow">Как это работает</span>
            <h2>Три шага до готовой страницы</h2>
            <div className="steps">
              {steps.map((step) => (
                <article key={step.title} className="step">
                  <h3>{step.title}</h3>
                  <p className="muted">{step.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="section-tight" id="faq">
          <div className="container">
            <span className="eyebrow">Вопросы</span>
            <h2>Частые вопросы</h2>
            <div className="faq">
              {faq.map((item) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="section-tight">
          <div className="container">
            <div className="cta">
              <h2>Готовы наполнить страницу?</h2>
              <p>Попроси агента добавить тарифы, форму или новый блок — основа уже на месте.</p>
              <a className="btn" href="#features">Начать</a>
            </div>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="container">{APP_NAME} · стартовый лендинг CodeSage</div>
      </footer>
    </>
  );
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
  else if (id === "landing") files = landingTemplate(name);
  else if (id === "vanilla-ts") files = vanillaTemplate(name, true);
  else if (id === "vanilla-js") files = vanillaTemplate(name, false);
  else if (id === "html") files = htmlTemplate(name);
  else if (id === "empty") files = emptyTemplate(name);
  else if (id === "tg-bot-chat") files = tgBotChatTemplate(name);
  else if (id === "tg-bot-app") files = tgBotAppTemplate(name);
  else if (id === "apk") files = apkTemplate(name);
  else files = pythonTemplate(name);

  return { files, policyMd: policyFor(name) };
}
