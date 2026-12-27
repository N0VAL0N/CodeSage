# Зона лендинга

Всё, что относится к маркетингу, живёт здесь — вне общего ядра приложения.
Задача папки: агент (и человек) правит лендинг, не читая `lib/ide`, `components/project` и остальной воркспейс.

## Структура

| Путь | Что это |
|---|---|
| `content.ts` | Общий контент обоих вариантов: цены берутся из `@/lib/billing/catalog`, тексты и FAQ — отсюда |
| `style-switch.ts` | Переключатель стиля «строгий ↔ альтернативный» (`styleSwitchHref`) |
| `components/chrome/` | Общая обвязка: `Header`, `HeaderNav`, `Footer`, `StyleSwitch`, `ThemeToggle` |
| `components/classic/` | Секции строгого лендинга (`/`, `/business`, `/how-it-works`, `/pricing`, `/security`) |
| `components/v2/` | Секции альтернативного лендинга (`/landing`, `/landing/*`) |
| `pages/classic/`, `pages/v2/` | Сами страницы (`default` + `metadata`) |
| `__tests__/` | Тесты зоны (`style-switch.test.ts`) |

## Что осталось в `app/`

Только маршруты — Next.js собирает сегменты только из `app/`:

- `app/(marketing)/**/page.tsx` — однострочные реэкспорты `@/landing/pages/classic/*`;
- `app/landing/**/page.tsx` — однострочные реэкспорты `@/landing/pages/v2/*`;
- `app/(marketing)/layout.tsx` и `app/landing/layout.tsx` — обвязка маршрута (шапка/подвал).

URL не менялись: `/`, `/business`, `/how-it-works`, `/pricing`, `/security` — строгий вариант;
`/landing`, `/landing/business`, `/landing/how-it-works`, `/landing/pricing`, `/landing/security`, `/landing/universities` — альтернативный.

## Стили

CSS лендинга (`--lp-*`, `.landing-v2`) остаётся в `apps/web/src/app/globals.css`: Tailwind v4 не собирает CSS из папки автоматически, а перенос палитры в отдельный файл — отдельная задача.

## Правила

- `landing/` **никогда** не импортирует `@/lib/ide/*`, `@/components/project/*`, `@/lib/server/*` — только общие примитивы (`@/components/ui/*`, `@/lib/utils`, `@/lib/billing/catalog`, `@/lib/core/agent/budget`).
- Обратное направление разрешено: `app/` импортирует `@/landing/*`.
- Никаких новых цифр в текстах: цены и лимиты — из `catalog.ts`/`budget.ts`.
