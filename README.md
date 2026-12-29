# CodeSage

Мультитул для разработки и обучения с ИИ в браузере: **агент-разработчик + сократический
наставник + песочница с редактором** в одном воркспейсе. Наставник **не пишет код за вас**:
он читает проект, показывает дефект, задаёт вопросы и доводит до решения руками — уровни
подсказок растут от «где смотреть» до «вот патч». Сверху — генератор личных задач, классы для
преподавателя и бот поддержки. Ставится нулём: браузерная песочница `memfs` +
`esbuild-wasm`, папка проекта открывается с диска (File System Access API в Chromium) или живёт
в `localStorage`.

## Что внутри

- **Наставник** (сократический диалог) ведёт по учебному плану: попытки → уровень подсказки,
  XP, стрик, «фон ≠ задача» в промпте, чтобы модель не уезжала в лекцию.
- **Агент** правит код инструментами (`read_file`, `search_code`, `create_file`, `append_file`,
  патчи SEARCH/REPLACE, терминал, git, предпросмотр) и **показывает диффы** — по настройке
  применяет сразу по потоку или ждёт «Применить». Ответ идёт SSE-потоком: первый токен виден
  сразу, «Стоп» обрывает раунд, «Повторить» повторяет последний запрос. Перед каждой правкой
  ставится git-чекпоинт, откат — одной кнопкой в «Истории». Большие файлы читаются страницами:
  `read_file` принимает `offset`/`limit` и отдаёт до 6 000 символов с подписью «показано M из N»,
  а новый файл пишется целиком одним `create_file` (лимит в 10 000 символов остался только у
  `append_file` и `create_file` с `overwrite`).
- **Проект с нуля или импорт.** `/project/new` принимает папку/файлы, демо и модалку
  «Создать с нуля»: Лендинг, React + TypeScript, TypeScript, JavaScript, HTML + CSS, Python,
  **Пустой**, **ТГ-бот: чат** (Node.js + grammY, тесты и CI), **ТГ-бот: мини-приложение**
  (Mini App + публикация на GitHub Pages) и **APK (Android)** (Capacitor-обёртка + сборка APK
  в GitHub Actions). В шаблонах уже есть дизайн-токены и классы (`STARTER_STYLES`), а «Лендинг»
  собирает hero, карточки, шаги и FAQ. Шаблон проходит тот же анализ и маскер, стартовые файлы
  сразу становятся первым чекпоинтом.
- **GitHub: публикация из чата и панели.** Панель «GitHub» на вкладке «Изменения» (и инструменты
  агента `github_create_repo`, `github_push`, `github_enable_pages`, `github_check_build`):
  вход кнопкой «Войти через GitHub» (OAuth App, права `repo workflow`), а без настроенного OAuth —
  personal access token; токен уходит на сервер и живёт в KV, в браузер не возвращается (виден
  только логин). Можно создать репозиторий, отправить снимок файлов одним коммитом (Git Data API),
  забрать ветку (pull, перед этим авточекпоинт), включить GitHub Pages и посмотреть сборки Actions:
  ссылка на `app-debug-apk` скачивается zip-ом через наш роут, файл приходит в чат ссылкой.
  Сборка APK и деплой Mini App работают через `.github/workflows` из шаблонов — браузер APK
  не собирает.
- **Форматы воркспейса — один реестр.** `apps/web/src/lib/core/formats.ts` решает, что попадёт в VFS,
  что уйдёт в анализ и что соберёт предпросмотр: JS/TS/JSX/TSX, Python, Rust, Go, C, C++,
  C#, CSS/HTML/MD/конфиги. На сервер отправляется только код; `.env` остаётся на устройстве.
  Предпросмотр: JS/TS — esbuild (`{ js, css }` в `<style>`), HTML — инлайн локальных CSS/JS,
  CSS-only — образец страницы, Python — Pyodide из CDN, нативные языки — честная ошибка
  «внешний тулчейн».
- **Редактор — Monaco из локальной раздачи** `/monaco/vs`: вкладки, настройки шрифта/таба/minimap,
  `F12` через индекс символов, форматирование Prettier, поиск/замена по проекту, файловые
  операции и мобильное редактирование. ZIP-выгрузка (`fflate`) не включает `.env`/`.git`/
  `node_modules`; «Записать в папку» сама открывает picker, если handle ещё не выдан.
- **Граф кода в духе Graphify.** `apps/web/src/lib/ide/graph.ts` строит граф импортов и вызовов и
  impact-анализ без LLM и без сети: инструменты `get_dependency_graph`, `get_call_graph`,
  `get_impact_analysis` доступны агенту, вкладка «Граф» показывает кликабельные узлы и связи.
- **Два контура** (`dev_solo` — «Разработка», `learn_with_teacher` — «Наставник») — это данные,
  а не `if` в роуте: свой набор инструментов и своя инструкция. Список инструментов фильтрует
  сервер, клиентский контур — не более чем запрос. В `learn_with_teacher` и режиме задания
  доступен только наставник: агент отключён и в UI, и на его API.
- **Правила проекта.** Если в открытой папке лежат `AGENTS.md`, `HARDCODE.md` или
  `.codesage/rules.md`, агент получает их в контекст до первой правки — третьим system-сообщением
  после инструкции контура, поэтому кэш-префикс не меняется. Читает файлы клиент из песочницы,
  пути и размер проверяет сервер (`apps/web/src/lib/core/agent/project-rules.ts`).
- **Воркспейс: полный или минималистичный.** `/settings` хранит выбор в `localStorage`
  (`workspace-mode`). Минималистичный `MinimalWorkspace` — одно поле задачи с вложениями и
  переключателем «Агент / Наставник»; кнопка «Редактор» открывает слева редактор с файлами и
  git-ветками прямо на том же экране, справа сворачиваемые «Терминал / Браузер / Изменения».
  Итоговый ответ рендерится markdown, reasoning и шаги сворачиваются в «Размышления».
- **Живые правки и настройки агента.** В `/settings` есть переключатели автономности
  (`agent-settings`): правки применяются в редактор по мере потока (как Cline/Cursor), команды
  терминала и остальные изменяющие инструменты по умолчанию спрашивают «Разрешить / Отклонить».
- **DOM-агент** проверяет результат в предпросмотре: модель один раз отдаёт план шагов,
  harness исполняет `click`/`type`/`assert`, отдельным вызовом приходит отчёт — два платных
  раунда на сценарий вместо десяти.
- **Деньги стережёт недельная квота токенов**, а не количество шагов: Free — 300k в неделю,
  Standard — 2M, Pro — 8M, Team — 30M на команду из 5 человек (гостю 300k по IP). В квоту идут
  только «новые» токены (промахи кэша + ответ модели), попадания в кэш — нет. Тарифы: Standard
  690 ₽/мес, Pro 1990 ₽/мес, Team 6990 ₽/мес; при 80% появляется мягкое предупреждение, при
  100% — докупка +2M за 299 ₽ или переход выше. Отдельно есть тариф **«Тестировщик»** (30M в
  неделю, генерация задач включена): он не продаётся, а открывается в профиле токеном из env
  `CODESAGE_TESTER_TOKENS`. Цифры живут в env и `apps/web/src/lib/billing/catalog.ts`.
- **Аккаунты и классы** — вход по почте и паролю, серверные сессии в Postgres (`sessions`),
  преподаватель создаёт класс (страница класса: роль, участники, копирование кода,
  дашборд/отчёты/конструктор, статусы сдач цветными плашками) и печатает **личные ключи учеников**
  «Имя → Ключ» (`/classes/[id]/keys`): ученик вводит ключ в профиле и попадает в класс с тарифом
  лицензии. Вход по 8-символьному коду класса тоже остался. Classroom закрыт по блоку 25: история
  попыток в отчёте, сигналы анти-чита (время, вставки, копирования), экспорт CSV/JSON. Сам класс
  создаёт и ключи выдаёт только владелец активной **лицензии организации** («Преподаватель», «ВУЗ»,
  «Компания») — лицензия появляется после погашения ключа лицензии в профиле; смета и цены — в
  `/profile#plans`, иначе `403 license_required`.
- **Тарифы внутри аккаунта.** `/profile#plans` показывает текущий тариф, все планы с ценами и
  квотами из `catalog.ts`, недельную и месячную ёмкость и докупку +2M за 299 ₽ — без перехода
  на маркетинговый лендинг. «Тарифы и квоты» в сайдбаре ведут туда же. Там же блок активации:
  ключ лицензии `CODESAGE-LIC-…` (после оплаты), личный ключ ученика или токен тестировщика
  (`POST /api/billing/activate`), рядом — блок «Лицензия преподавателя».
- **Задачи (личная практика).** `/tasks` — генератор вместо статического каталога: выбираешь
  сложность, стек и тему, задача приходит файлами и проверками и открывается в песочнице
  `/tasks/generated/[id]/solve`. Генерация включена в Pro/Team/«Тестировщик» и не тратит
  недельную квоту токенов; сами задачи живут в `localStorage`. Решённая задача (все проверки
  зелёные) даёт XP, продлевает стрик и помечается «решено», список сохранённых задач виден
  на `/tasks`. Старый `/app` («Маршрут») удалён и редиректит на `/home`; маршрут остался
  контентом для плана наставника (`packages/content/src/curriculum`).
- **Тема лендинга и приложения.** Один переключатель светлой/тёмной темы на весь сайт
  (`ThemeToggle` в шапке основного лендинга и `/landing`): палитра дополнительного лендинга
  переведена на переменные `--lp-*` и следует теме.
- **Бот поддержки.** `/support` — чат: сначала детерминированный FAQ по базе знаний (цены,
  квоты, ключи вуза, классы, прогресс, форматы, ошибки 429/503), затем модель с тем же
  факт-листом. Роут `/api/support/chat` тратит общую недельную квоту, ограничен
  `SUPPORT_RATE_LIMIT` и держит историю не длиннее 6 реплик.
- **Лицензии проверяемы.** `licenses:check` обходит установленные `node_modules` и падает на
  GPL/AGPL/SSPL/BUSL/NC. Политика и исключения — в [`LICENSES.md`](./LICENSES.md).

## Монорепо

```
package.json + turbo.json + pnpm-workspace.yaml   оркестрация: pnpm dev|build|lint|test|check-types → turbo
apps/web                                          приложение Next.js (весь код продукта, конфиги, скрипты)
packages/content                                  пакет @codesage/content: маршрут, справочники задач, подсказки
```

- Менеджер пакетов — **pnpm 10** (`corepack enable pnpm`). Зависимости и app-скрипты живут в
  `apps/web/package.json`, контент подключается как `workspace:*`.
- Контент импортируется как `@codesage/content/*`; алиасы продублированы в
  `apps/web/tsconfig.json`, `apps/web/vitest.config.mts` и `apps/web/next.config.ts`
  (`transpilePackages`) и должны совпадать.
- `.env.local` лежит в `apps/web` (шаблон — `.env.example` в корне).
- **Vercel:** Root Directory проекта — `apps/web`, build command — `pnpm build`
  (или `turbo run build` из корня воркспейса), output — `.next` внутри `apps/web`.

### Деплой на Vercel

1. **Root Directory** проекта — `apps/web` (Settings → Build and Deployment). Framework Preset
   определяется как Next.js сам; Install Command и Build Command можно не переопределять:
   `pnpm install` идёт из корня воркспейса, сборка — `pnpm build` (или `turbo run build` из корня).
   **Include files outside the root directory in the Build Step** оставьте включённым — иначе
   сборка не увидит `packages/content`.
2. **Lock-файл в репозитории должен быть один — `pnpm-lock.yaml`.** Vercel выбирает менеджер пакетов
   по lock-файлу, а npm не понимает `workspace:*`: старый `package-lock.json` удаляем одним коммитом
   с новым lock-файлом — `corepack enable pnpm && pnpm install && git rm package-lock.json`.
3. **Node.js 22.x** (в `apps/web/package.json` — `engines.node: ">=22"`).
4. **Переменные окружения** (Production и Preview) — из таблицы ниже: `DEEPSEEK_API_KEY`,
   `DATABASE_URL`, `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` (или `KV_REST_API_*`),
   `CODESAGE_TESTER_TOKENS`, при необходимости лимиты и квоты. Сборка проходит и без них, но
   рантайм без ключей отвечает понятной ошибкой.
5. **Что в конфиге важно не сломать:** `outputFileTracingRoot` указывает на корень монорепо;
   `outputFileTracingIncludes` тащит `public/wasm` в `/api/**` и копию esbuild-wasm
   (`.runtime/esbuild-wasm`) в `/api/assignments/**`; `sync-wasm.js` и `patch-almostnode.js`
   вызываются прямо в `dev`/`build`, а не через `pre*`-хуки (turbo и pnpm их не запускают).
   На Vercel лаунчер Next делает `process.chdir(__dirname)`, поэтому `process.cwd()` в функциях —
   это `apps/web` (на это опираются чтение грамматик и загрузка копии esbuild-wasm).

## Быстрый старт

```bash
corepack enable pnpm                       # менеджер пакетов из package.json (pnpm@10.0.0)
pnpm install                               # postinstall подтянет wasm (apps/web/scripts/sync-wasm.js)
cp .env.example apps/web/.env.local         # или создайте apps/web/.env.local руками
pnpm dev                                   # http://localhost:3000 (turbo → @codesage/web dev)
```

Нужен только Next.js без turbo: `pnpm --filter @codesage/web dev` (или `cd apps/web && npm run dev`).

Минимум для локальной работы — `DEEPSEEK_API_KEY` (без него LLM-роуты честно отвечают ошибкой,
а песочница и учебный контур работают). Полный список переменных — в таблице ниже и в
[`AGENTS.md`](./AGENTS.md).

## Переменные окружения

| Переменная | Зачем | Без неё |
|---|---|---|
| `DEEPSEEK_API_KEY` | LLM-роуты (`/api/agent/chat`, `/api/mentor/chat`, `/api/agent/plan`, `/api/lessons/generate`, `/api/support/chat`) | роут отвечает понятной ошибкой |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (или `KV_REST_API_URL` + `KV_REST_API_TOKEN`) | история чата, факты памяти, общий rate limit и недельная квота (`INCRBY`) | память, лимиты и квота живут на инстанс, в лог идёт предупреждение |
| `FREE_WEEKLY_TOKENS`, `STANDARD_WEEKLY_TOKENS`, `PRO_WEEKLY_TOKENS`, `TEAM_WEEKLY_TOKENS`, `TESTER_WEEKLY_TOKENS` | недельная квота токенов агента и наставника (Free 300k, Standard 2M, Pro 8M, Team 30M, «Тестировщик» 30M на аккаунт) | значения по умолчанию |
| `CODESAGE_TESTER_TOKENS` | токены тарифа «Тестировщик» через запятую: вводятся в `/profile` → «Активировать» и ставят `users.plan='tester'` (генерация задач и все возможности включены) | токен отклоняется как неизвестный ключ |
| `UNLIMITED_WEEKLY_TOKENS`, `CODESAGE_UNLIMITED_USERS` | внутренний безлимит: технический потолок недельной квоты (1B) и список id/почт через запятую, которым тариф подменяется на каждый запрос | безлимит выключен, потолок 1 000 000 000 |
| `AGENT_MAX_TOKENS` | лимит вывода одного раунда агента (8000) | 8000 |
| `AGENT_CHAT_RATE_LIMIT`, `MENTOR_CHAT_RATE_LIMIT`, `AGENT_HISTORY_RATE_LIMIT`, `BROWSER_AGENT_RATE_LIMIT`, `AGENT_PLAN_RATE_LIMIT` | лимиты запросов в минуту (20 / 30 / 60 / 12 / 10) | значения по умолчанию |
| `LESSONS_RATE_LIMIT`, `SUPPORT_RATE_LIMIT` | генерация черновиков заданий и чат поддержки в минуту (10 / 20) | значения по умолчанию |
| `SUPPORT_MAX_TOKENS` | лимит ответа бота поддержки (800) | 800 |
| `AUTH_RATE_LIMIT`, `CLASSES_RATE_LIMIT`, `PROGRESS_RATE_LIMIT` | попытки входа/регистрации, запросы классов и прогресса в минуту (10 / 30 / 60) | значения по умолчанию |
| `GITHUB_RATE_LIMIT` | запросы к GitHub-мосту в минуту: подключение, push/pull, репозитории, Pages, сборки, артефакт (20) | значение по умолчанию; токен GitHub пользователя хранится в KV, не в env |
| `GITHUB_OAUTH_CLIENT_ID` + `GITHUB_OAUTH_CLIENT_SECRET` | кнопка «Войти через GitHub» (OAuth App, scope `repo workflow`, redirect URI `<домен>/api/github/oauth/callback`) | панель предлагает вставить PAT вручную |
| `GITHUB_OAUTH_REDIRECT_URI` | свой адрес возврата OAuth, если приложение зарегистрировано на конкретный домен | адрес собирается из запроса |
| `DATABASE_URL` | Postgres (Neon): аккаунты, сессии, прогресс (`learning_progress`), классы, лицензии | вход, классы, биллинг и синхронизация прогресса отвечают 503, остальное работает |
| `CODESAGE_DEV_USER_ID` | активация ключа и квота без входа (только вне продакшена) | `/api/billing/activate` отвечает 401 |

## Скрипты

| Команда | Что делает |
|---|---|
| `pnpm dev` / `pnpm build` / `pnpm lint` / `pnpm test` / `pnpm check-types` | корень: `turbo run …` по воркспейсам (`apps/web`, `packages/content`) |
| `pnpm --filter @codesage/web run start` | прод-запуск Next.js после сборки (wasm синхронизируется в `dev`/`build` и `postinstall`) |
| `pnpm --filter @codesage/web test` / `… run test:watch` | Vitest: сейчас **111 файлов / 911 тестов** |
| `pnpm --filter @codesage/web run licenses:check` | аудит лицензий по установленным `node_modules` (коммерческая совместимость) |
| `pnpm --filter @codesage/web run test:cache` | проверка кэш-префиксов промптов |
| `pnpm --filter @codesage/web run db:push` / `… db:studio` | миграции и студия Drizzle (читают `apps/web/.env.local`) |
| `pnpm --filter @codesage/web run licenses:issue <kind> <seats> [plan] [months]` | ключ лицензии для покупателя после оплаты: `kind` — `teacher` \| `university` \| `company`, `plan` — тариф мест (`pro` по умолчанию, `student_pro` → Standard, `team`, `tester`, `unlimited`), `months` — срок с момента активации (12 по умолчанию) |
| `pnpm --filter @codesage/web run keys:generate "<ВУЗ>" <мест> [plan] [kind]` | админский обход: организация + лицензия без владельца + пачка ключей-мест (прав вести классы не даёт); `plan` — `student_pro` → Standard, `pro` → Pro, `team` → Team, `tester` → «Тестировщик» (старые `generator`-алиасы дают Team) |

Гейт перед любым коммитом из корня: `pnpm check-types` → `pnpm lint` → `pnpm test` → `pnpm build`
(то же по отдельности в `apps/web`: `npm run check-types` → `npm run lint` → `npm test` → `npm run build`,
и `npm run check-types` в `packages/content`). Тот же набор плюс `licenses:check` гоняет GitHub
Actions (`.github/workflows/ci.yml`) на push в `main`, на PR и вручную — Vercel собирает прод, но
тесты не запускает.

## Как устроено

```
браузер                                   сервер (route handlers)
├─ Monaco + песочница                      ├─ /api/agent/chat    — SSE-раунд агента (текст + tool_calls)
│  (memfs + esbuild-wasm, almostnode)      ├─ /api/agent/browser — план и отчёт DOM-агента
├─ контекст: скелет, диффы, ошибки ───────▶├─ /api/mentor/chat    — SSE-стрим наставника
├─ клиент агента: инструменты, диффы       ├─ /api/agent/history — память диалога в KV
│  и применение патчей                     ├─ /api/plan/{next,step} — учебный план
│                                          ├─ /api/progress      — XP, стрик, шаги (Postgres)
└─ предпросмотр + DOM-мост (postMessage)   ├─ /api/auth/*        — вход, выход, «кто я» (сессии)
                                           ├─ /api/classes[/join] — классы и коды приглашений
                                           ├─ /api/assignments   — задания, сдачи и отчёт
                                           ├─ /api/lessons/generate — задание/практика (LLM)
                                           ├─ /api/tasks/quota   — доступ к генератору (Pro/Team: unlimited)
                                           ├─ /api/support/chat  — бот поддержки (FAQ → LLM, общая квота)
                                           └─ /api/billing/activate — ключи лицензий (Postgres)
```

Ключевые инварианты (полностью — в [`AGENTS.md`](./AGENTS.md)):

- **Кэш-префикс неизменен.** Первый system-месседж собирается один раз; правка текста промпта
  сбрасывает кэш у всех контуров, поэтому такие изменения идут отдельным коммитом.
- **Сервер — единственный источник правды по контуру**: `filterTools` и `enforceSystemMessages`
  живут только в роутах.
- **Любой новый LLM-роут** (кроме `/api/lessons/generate`, где доступ решают тариф/роль и rate limit,
  а токенная квота не тратится) обязан звать `safeReadBudget` до вызова модели и
  `safeChargeBudget` после — иначе появляется обход квоты. Бот поддержки сначала отвечает по
  базе знаний без модели и только потом тратит квоту.
- **Секреты только на сервере**: ключи провайдеров и KV-токены не попадают в `"use client"`
  даже транзитом.
- **Песочница — memfs**: агенту `delete_file` доступен только в `dev_solo` (в режиме задания
  запрещён), удаление обратимо — авточекпоинт и откат возвращают файл; переименование агенту
  недоступно, каталоги создаются через `VirtualFileSystem.writeFile`.
- **Молчаливых срезов нет**: `read_file` и `cat` отдают страницу `FILE_PAGE_CHARS` (6 000 символов,
  `lib/ide/file-page.ts`) с подписью «показано M из N; остальное — read_file с offset», история
  режется с той же подписью «обрезано: показано M из N», а повторный `cat` не отдаёт файл снова —
  он подсказывает `read_file` с `offset`. Ключ чтения — `путь#offset`, поэтому вторая страница не
  считается повтором.
- **БД — ленивый клиент** (`getDb()`), драйвер `neon-http` без интерактивных транзакций:
  многошаговые записи через `db.batch` или условный `UPDATE`.
- **Правила проекта — в динамической части контекста**: `AGENTS.md`, `HARDCODE.md`,
  `.codesage/rules.md` вставляются третьим system-сообщением (`injectProjectRules`), кэш-префикс
  не меняется.
- **Классы — по лицензии организации или тарифу «Тестировщик»**: `createClass` и выдача личных
  ключей проверяют `canCreateClasses(plan, hasClassLicense)` — владение активной лицензией
  (`org_licenses.ownerUserId`) после погашения ключа лицензии в профиле либо `users.plan = tester`;
  остальным `403 license_required`. Свободные места = `totalSeats −` выданные ключи (`409 no_seats`
  сверх лицензии); личный ключ ученика добавляет его в класс и права вести классы не даёт.

## Структура

```
package.json, turbo.json, pnpm-workspace.yaml   оркестрация воркспейсов (pnpm + turbo)
apps/web/package.json                 зависимости и app-скрипты (@codesage/web)
apps/web/next.config.ts, tsconfig.json, eslint.config.mjs, vitest.config.mts, drizzle.config.ts
apps/web/scripts                      sync-wasm.js, patch-almostnode.js, generate-keys.ts, check-licenses.mjs
apps/web/public                       статика; wasm/monaco/esbuild генерируются и не коммитятся
apps/web/src/landing                  лендинг: pages/classic|v2, components/classic|v2|chrome, content.ts,
                             style-switch.ts, README; в app/(marketing) и app/landing — однострочные реэкспорты
apps/web/src/app/(app)                /home (аккаунт и классы), /project, /tasks[/generated/[id]/solve],
                             /support (бот поддержки), /classes/[id][/dashboard][/assignments][/reports],
                             /profile (аккаунт, тарифы, ключ), /settings; /app → редирект на /home
apps/web/src/app/(auth)               /login, /register — одна колонка, без сайдбара
apps/web/src/app/api                  LLM-роуты, память диалога, вход, классы, задания, поддержка, биллинг
apps/web/src/components/workspace     три панели с ресайзом, меню как в VS Code, палитра команд
apps/web/src/components/project       наставник, агент, диффы, метры токенов и квоты
apps/web/src/lib/core                 формат-реестр (formats.ts), агент, контуры, контекст, план, диффы,
                             парсер, маскер, правила входа
apps/web/src/lib/ide                  движок: memfs, esbuild-wasm, инструменты (search_code, find_symbol, граф), DOM-мост
apps/web/src/lib/server               KV, rate limit, квота, сессии, пароли, классы и задания (только сервер)
apps/web/src/lib/support              база знаний бота поддержки и разбор истории (чистые функции)
apps/web/src/lib/client               состояние редактора, применение патчей, сессии агента, прогресс и тема
apps/web/src/db, apps/web/src/lib/billing  схема Drizzle (аккаунты, сессии, классы, задания, лицензии) и ключи,
                             каталог тарифов и лицензий организаций (INSTITUTION_CATALOG)
apps/desktop                          каркас десктопной оболочки (Tauri 2, src-tauri/ + README); не собирался,
                             эксперимент «веб как сайдкар» откатан в ветку wip/desktop-next-sidecar
.github/workflows/ci.yml, .codesage/rules.md  гейт в GitHub Actions и правила проекта для агента
packages/content/src/curriculum       учебный маршрут (юниты × шаги) для плана наставника
packages/content/src/tasks            справочники задач (категории, важность, XP) и типы
packages/content/src/tutor/hints.ts   уровни подсказок 1–5
```

Полная карта файлов (каждый файл репозитория и что в нём) — [`FILES.md`](./FILES.md): её читают
вместо обхода дерева, когда нужно найти владельца логики.

Документы проекта: [`FILES.md`](./FILES.md) — карта всех файлов репозитория;
[`function.md`](./function.md) — что делает продукт, схемы потоков и логика
кода; [`story.md`](./story.md) — история продукта по датам; [`Plan.md`](./Plan.md) — правила
работы, решения, оставшиеся задачи и пул идей; [`next.md`](./next.md) — что дальше: открытые
блоки, порядок и стратегия; [`REFACTORING.md`](./REFACTORING.md) — план распила агента и бэклог
рефакторинга; [`AGENTS.md`](./AGENTS.md) — окружение, гейты и правила для агентов;
[`HARDCODE.md`](./HARDCODE.md) — реестр констант, лимитов и rate limit;
[`LICENSES.md`](./LICENSES.md) — политика лицензий и исключения;
[`TEST_REPORT.md`](./TEST_REPORT.md) — ручной тест-отчёт и актуальный гейт.

## Ограничения (честно)

- Недельная квота токенов, лимит задач и общий rate limit списываются атомарным `INCRBY`
  (`KvStore.incr`). Денежный биллинг всё равно требует отдельной идемпотентности платежа:
  счётчик квоты её не заменяет.
- Без Redis память, лимиты и квота живут на инстанс — прод без Upstash не выпускаем.
- File System Access API есть только в Chromium: Safari/Firefox получают снимок в `localStorage`,
  папку на диске — нет.
- Neon — зарубежный хостинг; для 152-ФЗ нужен Postgres в РФ (схема Drizzle переезжает как есть).
- Письма с подтверждением почты нет: защита регистрации — лимит запросов `AUTH_RATE_LIMIT`.
- Гостевая квота считается по IP: один студент за NAT делит её с группой до входа в аккаунт.
- `search_code` ищет по тексту, `find_symbol` — по AST, граф — по импортам/вызовам:
  семантического поиска (embeddings) пока нет.
- Предпросмотр собирает JS/TS/JSX/TSX/JSON/CSS (esbuild), HTML (инлайн локальных CSS/JS),
  CSS-only и Python (Pyodide из CDN). SCSS/SASS/LESS, Markdown и нативные тулчейны
  (Rust/Go/C/C++/C#) открываются в VFS и редакторе, но не компилируются — честная ошибка.
- Скрытые тесты задания исполняются в `node:vm` с таймаутом, но `vm` — не граница безопасности:
  память и CPU студенческого кода ограничены лишь лимитами файла, теста и общего таймаута.
  Для публичного продакшена нужен worker/изолированный рантайм.
- Анти-чит — эвристика по времени и событиям вставки/копирования в браузере. Это сигнал
  преподавателю, а не доказательство: события можно подделать, поэтому сдача не блокируется.
  Экспорт готов: CSV по классу и JSON по сдаче.
- Режим задания отключает списание токенов только в чате агента; наставник и обычные проекты
  работают по недельной квоте.
- Тарифы, цены и докупка показаны внутри аккаунта (`/profile#plans`), но автоплатёж (СБП) ещё не
  подключён: подключение тарифа, счёт для команды и возврат оформляются через поддержку.
- Стрим, чекпоинты, редактор и граф кода у агента есть; дальше — push (19), rules/MCP (21),
  Monaco DiffEditor/панель проблем и WebContainers/изолированный рантайм для публичного продакшена.
- MPL/LGPL-зависимости используются без модификации (см. `LICENSES.md`); strict MIT-only —
  отдельное бизнес-решение (блок 30), а не текущее состояние.

