<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## CodeSage: окружение и гейты

**Переменные окружения**

| Переменная | Зачем | Без неё |
|---|---|---|
| `DEEPSEEK_API_KEY` | LLM-роуты (`/api/agent/chat`, `/api/mentor/chat`, план, `/api/lessons/generate`) | роут отвечает понятной ошибкой, память работает |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (или `KV_REST_API_URL` + `KV_REST_API_TOKEN`) | история чата и факты памяти в проде | память живёт на инстанс (в лог уходит предупреждение) |
| `AGENT_CHAT_RATE_LIMIT`, `MENTOR_CHAT_RATE_LIMIT`, `AGENT_HISTORY_RATE_LIMIT` | лимит запросов в минуту (по умолчанию 20/30/60) | значения по умолчанию |
| `BROWSER_AGENT_RATE_LIMIT` | сценарии предпросмотра в минуту (`/api/agent/browser`, по умолчанию 12) | значение по умолчанию |
| `LESSONS_RATE_LIMIT` | генерация черновиков заданий в минуту (`/api/lessons/generate`, по умолчанию 10) | значение по умолчанию |
| `AUTH_RATE_LIMIT`, `CLASSES_RATE_LIMIT`, `PROGRESS_RATE_LIMIT` | вход/регистрация, классы и задания, прогресс в минуту (по умолчанию 10/30/60) | значения по умолчанию |
| `FREE_DAILY_TOKENS`, `PRO_DAILY_TOKENS` | дневная квота токенов агента и наставника (`src/lib/server/token-budget.ts`, по умолчанию 100k/100k; генератор задач её не тратит) | значения по умолчанию |
| `FREE_DAILY_TASKS` | генераций задач в сутки на Free (`src/lib/server/task-quota.ts`, по умолчанию 3; Pro — безлимит) | значение по умолчанию |
| `DATABASE_URL` | Postgres (Neon) для аккаунтов, сессий, прогресса, классов, заданий и лицензий (`src/db/*`) | вход, классы, задания, прогресс и биллинг отвечают 503, остальной продукт работает |
| `CODESAGE_DEV_USER_ID` | локальная проверка активации ключа и квоты без входа (только вне продакшена) | `/api/billing/activate` отвечает 401 |

**Гейт перед любым коммитом:** `npx tsc --noEmit` → `npm run lint` → `npm test` → `npm run build`.

**Правила, которые легко нарушить**

- Кэш-префикс — инвариант: первый system-месседж (`contextPayload.cachePrefix`) не меняется никогда, второй — `buildSystemInstruction(profile)` из `src/lib/core/profiles/instruction.ts`; правка текста промпта меняет префикс у всех контуров, поэтому такие изменения — отдельным коммитом.
- Контур — это данные: новый режим = запись в `src/lib/core/profiles/registry.ts`, а не `if` в роуте. Список инструментов фильтрует только сервер (`filterTools`), клиентский `contour` — не более чем запрос.
- DOM-агент — план-harness: модель вызывается **дважды** на сценарий (`/api/agent/browser`, `mode: plan` и `mode: report`), шаги исполняет `runBrowserPlan` в клиенте. Не превращай `click`/`type`/`assert` в `tool_calls` модели: каждый такой шаг — отдельный платный раунд. Лимиты (`MAX_PLAN_STEPS`, `SNAPSHOT_MAX_CHARS`, `STEP_MAX_CHARS`) живут в `src/lib/ide/browser/protocol.ts` и обрезаются и на клиенте, и в роуте.
- Стоимость стережёт **дневная квота токенов**, а не раунды: `maxToolRounds` в `registry.ts` (6–10) — только защита от зацикливания. Любой новый LLM-роут (кроме `/api/lessons/generate`, где лимит — количество генераций) обязан звать `safeReadBudget` до вызова модели и `safeChargeBudget` после (в лимит идут промахи кэша + ответ, попадания в кэш — нет): иначе появится обход квоты.
- Ключи провайдеров и KV-токены — только серверные модули (`src/lib/server/*`, route handlers). В `"use client"` им нельзя попадать даже транзитом.
- `wasm`-файлы (`public/wasm`, `public/esbuild`) генерируются `scripts/sync-wasm.js` и не коммитятся.
- Песочница — `memfs`: удаление файлов не поддерживается, каталоги создаются через `VirtualFileSystem.writeFile`.
- БД: `getDb()` из `src/db` — ленивый клиент, только серверные модули. Драйвер `neon-http` не умеет интерактивные транзакции: многошаговые записи — `db.batch` или условный `UPDATE` (как в `src/lib/billing/license-logic.ts`).
- Схема БД — `src/db/schema.ts`: таблицы + `relations()`. Без relations relational-запросы (`with: { license: true }`) типизируются как `never`.
- Прогресс — `learning_progress` (`user_id` PK): XP, стрик и JSON-ключи шагов. Клиент держит кэш в localStorage и синхронизирует через `/api/progress`; мерж — `mergeProgress` из `src/lib/core/plan/progress.ts`.
- Задания класса — `src/lib/server/assignments.ts`: скрытые тесты отдаются **только** преподавателю (студенту — 404 на чужое задание), сдача идемпотентна (уникальный индекс `assignment_id + student_id`), файлы сдачи проверяются на принадлежность заданию. Сдача прогоняет скрытые тесты **до** записи: провал — `422 tests_failed` и статус `failed` (в «сдано X из Y» не считается), ошибка проверщика — 503. Полный отчёт (план, запросы, шаги, результаты) лежит в `submissions.report` и отдаётся только преподавателю через `GET /api/assignments/[id]/submission/[submissionId]`. Правила ввода и анти-оффтоп — чистые функции в `src/lib/classes/assignment-logic.ts`.
- Скрытые тесты — `src/lib/server/hidden-tests.ts` (только сервер): `esbuild-wasm` собирает каждый файл в CJS, `node:vm` исполняет код в отдельном контексте от тестового harness с таймаутом (1 с тест, 6 с сдача). Не пробрасывай в контекст модуля `expect`, `__scope` или функции из основного realm — это способ подменить проверку. `esbuild-wasm` помечен `serverExternalPackages`, его файлы добавлены в `outputFileTracingIncludes` для `/api/assignments/**`.
- Помощник преподавателя — `/classes/[id]/admin` + `POST /api/lessons/generate`: только сессия и `role === 'teacher'` для этого `classId`; rate limit `LESSONS_RATE_LIMIT` обязателен, дневная квота токенов на этот роут не действует, ключ DeepSeek инициализируется лениво (без ключа падает только генерация).
- Личная практика — `/tasks` без `classId`: сессия обязательна, Free списывает одну генерацию из `FREE_DAILY_TASKS` (`safeConsumeTaskQuota` до вызова модели, `safeRefundTaskQuota` на любой ошибке до выдачи задачи, Pro не тратит), `/api/auth/me` и `/api/tasks/quota` отдают остаток. Сгенерированная задача живёт в localStorage и открывается в `/tasks/generated/[id]/solve`; тесты собирает браузерный `esbuild-wasm` (`src/lib/sandbox/generated-run.ts`), не серверный проверщик.
- JSON-генерация задач (`/api/lessons/generate`) включает `response_format: json_object` и `thinking: {type:'disabled'}`: у `deepseek-flash` thinking включён по умолчанию и может занять весь лимит ответа, оставив `content` пустым. Явный `max_tokens` не задаётся — в non-thinking режиме провайдер даёт 8K по умолчанию, этого хватает задаче любого уровня.
- Режим задания — `withAssignmentPolicy` из `src/lib/core/profiles/assignment.ts`: терминал/коммиты выключены, `create_file` только при `allowCreateFiles`, патчи вне файлов задания отбрасываются. Квота в этом режиме не списывается, но rate limit и проверка членства остаются; включать иначе, чем через `assignmentId` из БД, нельзя.
- Индекс символов — `src/lib/ide/index/symbols.ts`: кэш по содержимому файла; не вызывай `parseSource` на каждый запрос и не поднимай `SYMBOL_FILES_LIMIT` без замеров — индекс живёт в памяти вкладки.
- Изменения схемы (`src/db/schema.ts`) требуют `npm run db:push` против `.env.local`; без этого новые колонки/таблицы дают 503 в заданиях и входе.
- Миграции/ключи: `npm run db:push`, `npm run db:studio`, `npm run keys:generate "<ВУЗ>" <мест>`; `drizzle.config.ts` читает `.env.local`.

