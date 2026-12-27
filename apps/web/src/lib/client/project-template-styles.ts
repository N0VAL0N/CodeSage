/**
 * Стартовая дизайн-система для шаблонов: токены, контейнер, hero, карточки,
 * кнопки, сетка и печать с `prefers-reduced-motion`. Агент переиспользует эти
 * классы (см. `VISUAL_DESIGN_GUIDE`), поэтому визуально богатый экран стоит
 * дешевле: не нужно писать базовый CSS заново в каждом проекте.
 *
 * Модуль без импортов и вынесен отдельно: `STARTER_STYLES` нужен и «своим»
 * шаблонам, и шаблонам ботов/APK (`project-templates-apps.ts`), а общий файл с
 * импортом в обе стороны дал бы циклическую зависимость. `project-templates.ts`
 * его реэкспортирует — импорт из него продолжает работать.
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
