import type { ProjectFile } from "@/lib/client/project-files";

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
];

export interface TemplateProject {
  files: ProjectFile[];
  policyMd: string;
}

const MAX_NAME = 60;

/**
 * Стартовая дизайн-система для шаблонов: токены, контейнер, hero, карточки,
 * кнопки, сетка и печать с `prefers-reduced-motion`. Агент переиспользует эти
 * классы (см. `VISUAL_DESIGN_GUIDE`), поэтому визуально богатый экран стоит
 * дешевле: не нужно писать базовый CSS заново в каждом проекте.
 */
export const STARTER_STYLES = `:root {
  color-scheme: light dark;
  --bg: #f5f7fc;
  --surface: #ffffff;
  --surface-2: #eef2fa;
  --border: #dce2ef;
  --text: #0f172a;
  --muted: #5a6478;
  --accent: #2563eb;
  --accent-2: #7c3aed;
  --accent-soft: rgba(37, 99, 235, 0.22);
  --radius: 18px;
  --shadow: 0 20px 45px -28px rgba(15, 23, 42, 0.4);
  --container: 1160px;
  font-family: "Inter", system-ui, -apple-system, "Segoe UI", sans-serif;
  line-height: 1.6;
  color: var(--text);
  background: var(--bg);
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0b0f1a;
    --surface: #111827;
    --surface-2: #172033;
    --border: #253046;
    --text: #f8fafc;
    --muted: #9aa5bd;
    --accent: #60a5fa;
    --accent-2: #a78bfa;
    --accent-soft: rgba(96, 165, 250, 0.22);
    --shadow: 0 24px 60px -32px rgba(0, 0, 0, 0.85);
  }
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
}

img, svg { display: block; max-width: 100%; }
button, input { font: inherit; }
a { color: inherit; text-decoration: none; }

h1, h2, h3 { line-height: 1.15; letter-spacing: -0.02em; }
h2 { margin: 12px 0 18px; font-size: clamp(1.5rem, 3vw, 2.25rem); }

.container { width: min(100% - 32px, var(--container)); margin-inline: auto; }

.section { padding: clamp(44px, 7vw, 88px) 0; }
.section-tight { padding: clamp(28px, 4vw, 48px) 0; }

.eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.topbar { border-bottom: 1px solid var(--border); background: var(--surface); }
.topbar-inner { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 16px 0; }
.brand { font-weight: 700; }

.hero { position: relative; overflow: hidden; padding: clamp(48px, 9vw, 104px) 0; }
.hero::before {
  content: "";
  position: absolute;
  top: -40%;
  left: -10%;
  width: 560px;
  height: 560px;
  background: radial-gradient(circle, var(--accent-soft), transparent 65%);
  pointer-events: none;
}
.hero > * { position: relative; }

.hero-inner {
  display: grid;
  gap: clamp(24px, 5vw, 56px);
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  align-items: center;
}
.hero h1 { margin: 16px 0; font-size: clamp(2rem, 5vw, 3.75rem); line-height: 1.05; letter-spacing: -0.03em; }
.hero h1 span {
  background: linear-gradient(120deg, var(--accent), var(--accent-2));
  background-clip: text;
  -webkit-background-clip: text;
  color: transparent;
}
.hero p { max-width: 56ch; margin: 0 0 28px; color: var(--muted); font-size: clamp(1rem, 1.5vw, 1.125rem); }

.actions { display: flex; flex-wrap: wrap; gap: 12px; }
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px 20px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: var(--text);
  color: var(--bg);
  font-weight: 600;
  cursor: pointer;
  transition: transform 180ms ease, box-shadow 180ms ease, border-color 180ms ease;
}
.btn:hover { transform: translateY(-2px); box-shadow: var(--shadow); }
.btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.btn-accent { background: linear-gradient(120deg, var(--accent), var(--accent-2)); color: #ffffff; }
.btn-ghost { background: transparent; color: var(--text); border-color: var(--border); }

.grid { display: grid; gap: 18px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
.card {
  padding: 22px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  box-shadow: var(--shadow);
  transition: transform 180ms ease, border-color 180ms ease;
}
.card:hover { transform: translateY(-4px); border-color: var(--accent); }
.card h3 { margin: 14px 0 8px; font-size: 1.05rem; }
.card p { margin: 0; color: var(--muted); }

.faq { display: grid; gap: 10px; max-width: 760px; }
.faq details { padding: 14px 18px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.faq summary { cursor: pointer; font-weight: 600; }
.faq p { margin: 8px 0 0; color: var(--muted); }

.muted { color: var(--muted); }
.footer { padding: 28px 0; border-top: 1px solid var(--border); color: var(--muted); font-size: 14px; }

.reveal { animation: rise 520ms ease both; }
.card:nth-child(2) { animation-delay: 80ms; }
.card:nth-child(3) { animation-delay: 160ms; }

@keyframes rise {
  from { opacity: 0; transform: translateY(14px); }
  to { opacity: 1; transform: none; }
}

@media (max-width: 900px) {
  .hero-inner { grid-template-columns: 1fr; }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; }
}
`;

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
  else files = pythonTemplate(name);

  return { files, policyMd: policyFor(name) };
}
