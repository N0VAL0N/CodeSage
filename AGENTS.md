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
| `AGENT_PLAN_RATE_LIMIT` | запросы общего плана агента в минуту (`/api/agent/plan`, по умолчанию 10) | значение по умолчанию |
| `BROWSER_AGENT_RATE_LIMIT` | сценарии предпросмотра в минуту (`/api/agent/browser`, по умолчанию 12) | значение по умолчанию |
| `LESSONS_RATE_LIMIT` | генерация черновиков заданий в минуту (`/api/lessons/generate`, по умолчанию 10) | значение по умолчанию |
| `AUTH_RATE_LIMIT`, `CLASSES_RATE_LIMIT`, `PROGRESS_RATE_LIMIT` | вход/регистрация, классы и задания, прогресс в минуту (по умолчанию 10/30/60) | значения по умолчанию |
| `FREE_DAILY_TOKENS`, `PRO_DAILY_TOKENS`, `GENERATOR_DAILY_TOKENS` | дневная квота токенов агента и наставника (`src/lib/server/token-budget.ts`, по умолчанию 100k у всех тарифов; генератор задач её не тратит) | значения по умолчанию |
| `DATABASE_URL` | Postgres (Neon) для аккаунтов, сессий, прогресса, классов, заданий и лицензий (`src/db/*`) | вход, классы, задания, прогресс и биллинг отвечают 503, остальной продукт работает |
| `CODESAGE_DEV_USER_ID` | локальная проверка активации ключа и квоты без входа (только вне продакшена) | `/api/billing/activate` отвечает 401 |

**Гейт перед любым коммитом:** `npx tsc --noEmit` → `npm run lint` → `npm test` → `npm run build`.

**Правила, которые легко нарушить**

- Кэш-префикс — инвариант: первый system-месседж (`contextPayload.cachePrefix`) не меняется никогда, второй — `buildSystemInstruction(profile)` из `src/lib/core/profiles/instruction.ts`; правка текста промпта меняет префикс у всех контуров, поэтому такие изменения — отдельным коммитом.
- Контур — это данные: новый режим = запись в `src/lib/core/profiles/registry.ts`, а не `if` в роуте. Список инструментов фильтрует только сервер (`filterTools`), клиентский `contour` — не более чем запрос.
- Форматы воркспейса — один реестр `src/lib/core/formats.ts`. Не добавляй расширения списками в парсер, folder-access, worker или UI: `CODE_EXTENSIONS` (анализ), `WORKSPACE_EXTENSIONS` (VFS) и `PROJECT_IMPORT_EXTENSIONS` (импорт) выводятся из `WORKSPACE_FORMATS`. Импорт читает CSS/JSON/HTML/MD/конфиги в песочницу, но в `/api/project/analyze` уходит только `isSupportedPath`; `.env` не импортируется, Python остаётся parse-only. Сессия считает размер всего воркспейса.
- Сборка предпросмотра — `BuildResult { js, css }` из `src/lib/ide/build-result.ts`: `buildProject` использует `outdir` (иначе esbuild не даёт CSS отдельным output), воркер передаёт оба поля, `createPreviewHtml` вставляет CSS отдельным `<style>` и экранирует `</style>`. Не возвращай CSS в JS-обёртку и не меняй контракт воркера мимо `BuildResult`; SCSS/SASS/LESS/HTML/MD имеют `loader: null` и не собираются.
- DOM-агент — план-harness: модель вызывается **дважды** на сценарий (`/api/agent/browser`, `mode: plan` и `mode: report`), шаги исполняет `runBrowserPlan` в клиенте. Не превращай `click`/`type`/`assert` в `tool_calls` модели: каждый такой шаг — отдельный платный раунд. Лимиты (`MAX_PLAN_STEPS`, `SNAPSHOT_MAX_CHARS`, `STEP_MAX_CHARS`) живут в `src/lib/ide/browser/protocol.ts` и обрезаются и на клиенте, и в роуте. `browser_snapshot` принимает `device: 'desktop' | 'mobile'`: мобильный режим выставляет iframe 390×844, а снимок начинается со строки `viewport: W×H`.
- Стоимость стережёт **дневная квота токенов**, а не раунды: лимита шагов у агента нет вообще, `maxToolRounds` удалён из профилей. Любой новый LLM-роут (кроме `/api/lessons/generate`) обязан звать `safeReadBudget` до вызова модели и `safeChargeBudget` после (в лимит идут промахи кэша + ответ, попадания в кэш — нет): иначе появится обход квоты. Генератор задач ограничен тарифом `generator` (`canGenerateTasks` в `src/lib/billing/plan.ts`), а не токенами.
- Стрим агента — `/api/agent/chat` с `stream: true`: текст уходит SSE-событиями `message`, reasoning — отдельным событием `reasoning` (поле `reasoning` в JSON-фолбэке), tool calls собираются из дельт в `src/lib/core/agent/request.ts` (не превращай каждый шаг в отдельный раунд), `usage` приходит один раз. Квоту списывай после `usage`, при обрыве до него — не списывай; двойного списания быть не должно. `AbortSignal` идёт из `AgentPanel`/`useAgentChat` → `runAgent` → route. Общий план задачи — `/api/agent/plan`: `ensure` генерирует его **один раз** и кладёт в KV под префиксом `agent-plan:`, `advance`/`reset` не вызывают модель; локальный план текущего запроса остаётся в `work-plan.ts`.
- Вывод чата: reasoning и промежуточный текст раундов с инструментами идут в `ChatItem.thinking` и рисуются свёрнутым `<details>`; tool/patch-события — только через `onTool`, не склеивай их с итоговым текстом в `onChunk`. Итоговый ответ — `MarkdownText` из `src/lib/client/markdown.ts` (без `dangerouslySetInnerHTML`), а `runner` возвращает `parseAIResponse(...).text`, чтобы `SEARCH/REPLACE`-блоки не попадали в ответ. `ChatComposer`/`ChatMessages` общие для агента и наставника.
- Ключи провайдеров и KV-токены — только серверные модули (`src/lib/server/*`, route handlers). В `"use client"` им нельзя попадать даже транзитом.
- `wasm`-файлы (`public/wasm`, `public/esbuild`) генерируются `scripts/sync-wasm.js` и не коммитятся.
- Песочница — `memfs`: агенту удаление файлов не поддерживается, каталоги создаются через `VirtualFileSystem.writeFile`. `VirtualFileSystem.remove` существует только для отката чекпоинта.
- Чекпоинты — `GitEngine.ensureCheckpoint` (коммит грязного состояния или HEAD) и `GitEngine.restore` (возвращает файлы коммита, удаляет добавленные после, HEAD не двигает). UI: `autoCheckpoint` в `use-ide-engine` перед агентом/патчем, `HistoryPanel` с кнопкой «откатить». Не превращай откат в `git reset --hard`: история должна оставаться. `GitEngine.status` отдаёт `modifiedAt` из VFS для списка «Недавние изменения» в минималистичном режиме.
- Проект с нуля — `src/lib/client/project-templates.ts`; шаблон проходит обычный `/api/project/analyze` и маскер. Не добавляй отдельный API «создать проект» в обход политики.
- БД: `getDb()` из `src/db` — ленивый клиент, только серверные модули. Драйвер `neon-http` не умеет интерактивные транзакции: многошаговые записи — `db.batch` или условный `UPDATE` (как в `src/lib/billing/license-logic.ts`).
- Схема БД — `src/db/schema.ts`: таблицы + `relations()`. Без relations relational-запросы (`with: { license: true }`) типизируются как `never`.
- Прогресс — `learning_progress` (`user_id` PK): XP, стрик и JSON-ключи шагов. Клиент держит кэш в localStorage и синхронизирует через `/api/progress`; мерж — `mergeProgress` из `src/lib/core/plan/progress.ts`.
- Задания класса — `src/lib/server/assignments.ts`: скрытые тесты отдаются **только** преподавателю (студенту — 404 на чужое задание), сдача идемпотентна (уникальный индекс `assignment_id + student_id`), файлы сдачи проверяются на принадлежность заданию. Сдача прогоняет скрытые тесты **до** записи: провал — `422 tests_failed` и статус `failed` (в «сдано X из Y» не считается), ошибка проверщика — 503. `assignments.stack` и `allowMultipleSubmissions` — обязательные поля формы (тесты и стартовые файлы тоже обязательны); если пересдача не разрешена, принятая работа отдаёт `409 locked`, а `failed` можно пересдать. Полный отчёт (план, запросы, шаги, результаты) лежит в `submissions.report` и отдаётся только преподавателю через `GET /api/assignments/[id]/submission/[submissionId]`. Правила ввода и анти-оффтоп — чистые функции в `src/lib/classes/assignment-logic.ts`.
- Скрытые тесты — `src/lib/server/hidden-tests.ts` (только сервер): `esbuild-wasm` собирает каждый файл в CJS, `node:vm` исполняет код в отдельном контексте от тестового harness с таймаутом (1 с тест, 6 с сдача). Не пробрасывай в контекст модуля `expect`, `__scope` или функции из основного realm — это способ подменить проверку. `esbuild-wasm` помечен `serverExternalPackages`, его файлы добавлены в `outputFileTracingIncludes` для `/api/assignments/**`.
- Конструктор задания — `/classes/[id]/assignments/new` (старый `/classes/[id]/admin` редиректит) + `POST /api/lessons/generate`: только сессия и `role === 'teacher'` для этого `classId`; rate limit `LESSONS_RATE_LIMIT` обязателен, дневная квота токенов на этот роут не действует, ключ DeepSeek инициализируется лениво (без ключа падает только генерация). Агент подставляет черновик в форму; преподаватель правит его перед сохранением.
- Личная практика — `/tasks` без `classId`: сессия обязательна и тариф должен быть `generator` (`canGenerateTasks`), иначе `403 generator_required` до вызова модели; `/api/tasks/quota` для Generator отдаёт `unlimited`. Free/Pro кнопку генерации не видят. Сгенерированная задача живёт в localStorage и открывается в `/tasks/generated/[id]/solve`; тесты собирает браузерный `esbuild-wasm` (`src/lib/sandbox/generated-run.ts`), не серверный проверщик.
- Классы: `/classes` — список групп; `/classes/[id]` — обзор, 3 последних задания, роли и вкладки; `/classes/[id]/assignments` — все задания; `/classes/[id]/reports` — таблица всех студентов по каждому заданию (`getClassReports`), только преподаватель. Новые API — `GET /api/classes/[id]` и `GET /api/classes/[id]/reports`.
- Classroom 25: анти-чит — `src/lib/classes/anti-cheat.ts` + `use-assignment-monitor` (время, вставки, копирования), это сигналы, а не блокировка. История попыток — `submissions.report.attempts` (сервер дописывает сам, клиент не доверяем). Экспорт — `src/lib/classes/report-export.ts` (CSV с BOM, JSON на клиенте).
- JSON-генерация задач (`/api/lessons/generate`) включает `response_format: json_object` и `thinking: {type:'disabled'}`: у `deepseek-flash` thinking включён по умолчанию и может занять весь лимит ответа, оставив `content` пустым. Явный `max_tokens` не задаётся — в non-thinking режиме провайдер даёт 8K по умолчанию, этого хватает задаче любого уровня.
- Режим задания — `withAssignmentPolicy` из `src/lib/core/profiles/assignment.ts`: терминал/коммиты выключены, `create_file` только при `allowCreateFiles`, патчи вне файлов задания отбрасываются. Квота в этом режиме не списывается, но rate limit и проверка членства остаются; включать иначе, чем через `assignmentId` из БД, нельзя.
- Tutor-only — `isTutorOnlyContext`/`isAgentAvailable` из `src/lib/core/profiles/access.ts`: `learn_with_teacher` и любой `assignmentId` (режим задания) не имеют вкладки «Агент» ни в полном, ни в минималистичном UI; `/api/agent/chat` и `/api/agent/plan` отвечают `403 tutor_only`. Не добавляй агентскую ветку в эти контуры. Наставник с `READY_CODE_ATTEMPTS` (3) попыток может выдать готовый код обычным markdown-блоком, а не `SEARCH/REPLACE`; патчи в учебном контуре по-прежнему не применяются автоматически.
- Режим воркспейса — `workspace-mode` в `src/lib/client/workspace-mode.ts` (по умолчанию `full`): `/project` рендерит либо текущий `WorkspaceLayout`, либо `MinimalWorkspace` (верхняя панель, центр с полем задачи и вложениями, справа сворачиваемые «Терминал / Браузер / Изменения»). Агентский чат живёт в `useAgentChat` на уровне `ProjectSessionView`, чтобы переключение режимов не теряло диалог; в минималистичном режиме нет декоративного аватара в углу и используются только токены темы.
- Индекс символов — `src/lib/ide/index/symbols.ts`: кэш по содержимому файла; не вызывай `parseSource` на каждый запрос и не поднимай `SYMBOL_FILES_LIMIT` без замеров — индекс живёт в памяти вкладки.
- Изменения схемы (`src/db/schema.ts`) требуют `npm run db:push` против `.env.local`; без этого новые колонки/таблицы дают 503 в заданиях и входе.
- Миграции/ключи: `npm run db:push`, `npm run db:studio`, `npm run keys:generate "<ВУЗ>" <мест> [plan]` (`plan` — `student_pro` или `generator`); `drizzle.config.ts` читает `.env.local`.
- Лицензии: `npm run licenses:check` — гейт коммерческой совместимости. GPL/AGPL/SSPL/BUSL/NC запрещены; MPL/LGPL-исключения и план strict MIT-only — в `LICENSES.md`. Новую зависимость добавляй только после проверки.

