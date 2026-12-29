# CodeSage — карта файлов

> Полная карта репозитория: что лежит в каждом файле и зачем он нужен. Документ для агента и
> человека: агент читает его вместо обхода дерева (`ls`/`read_file` по кругу), человек — вместо
> «а где это живёт?». Что делает продукт и как связаны части — в [`function.md`](./function.md),
> правила и гейты — в [`AGENTS.md`](./AGENTS.md), числа и лимиты — в [`HARDCODE.md`](./HARDCODE.md),
> история — в [`story.md`](./story.md).
>
> **Сокращения путей:** `src/...` — это `apps/web/src/...`, `content/...` — это
> `packages/content/src/...`. Новая строка в карте — обязанность того, кто добавил файл:
> «добавил файл — дописал строку» (иначе агент снова пойдёт сканировать репозиторий).

## Как читать карту

1. Сначала заголовок раздела — он говорит, что за слой (роуты, UI, чистое ядро, сервер).
2. Потом строка файла: `путь` — что внутри и чем файл владеет.
3. Если файл — чистый модуль (без `fetch`, VFS и React), он обязан быть покрыт тестом из
   последнего раздела: там перечислены все `__tests__` по папкам.

## Корень репозитория

| Файл | Что внутри |
|---|---|
| `README.md` | витрина продукта: что умеет, быстрый старт, переменные окружения, скрипты, деплой на Vercel, ограничения |
| `AGENTS.md` | окружение и гейты для агента: структура монорепо, переменные, инварианты, «грабли» |
| `HARDCODE.md` | реестр констант: лимиты, квоты, rate limit, цены, `TASK_XP` |
| `function.md` | функционал и логика кода: схемы потоков, таблицы инструментов, API, БД, тарифов |
| `FILES.md` | эта карта файлов |
| `story.md` | журнал по датам: что сделано, какой был гейт, что осталось руками |
| `Plan.md` | правила работы, зафиксированные решения, оставшиеся задачи и пул идей |
| `next.md` | открытые блоки, порядок работ и стратегия |
| `REFACTORING.md` | план распила агента и бэклог рефакторинга |
| `TEST_REPORT.md` | ручной тест-отчёт и актуальный гейт |
| `LICENSES.md` | политика лицензий зависимостей и исключения |
| `package.json` | только оркестрация: `pnpm dev\|build\|lint\|test\|check-types` → `turbo run …` (pnpm 10) |
| `turbo.json` | конфиг turbo: задачи и их зависимости |
| `pnpm-workspace.yaml` | воркспейсы: `apps/*`, `packages/*` |
| `pnpm-lock.yaml` | единственный lock-файл (Vercel выбирает менеджер пакетов по нему) |
| `.env.example` | шаблон `apps/web/.env.local`: ключ DeepSeek, KV, Postgres, квоты и лимиты |
| `.gitignore` | игнор: `node_modules`, `.next`, `out`, `.env*` (кроме `.env.example`), `public/wasm\|esbuild\|monaco`, `.runtime`, `.turbo`, `*.tsbuildinfo`, `next-env.d.ts` |
| `.github/workflows/ci.yml` | CI: `pnpm install --frozen-lockfile` → check-types → lint → test → build → `licenses:check` |
| `.codesage/rules.md` | короткий чек-лист для агента в этом же репозитории (третье system-сообщение) |
| `bench/README.md` | методика и результаты бенчмарка «CodeSage vs Cline» (только описание, кода нет) |

## apps/desktop — каркас десктопной оболочки (Tauri 2)

| Файл | Что внутри |
|---|---|
| `apps/desktop/README.md` | зачем оболочка, что есть, чего нет, откатанный эксперимент и черновик требований к настоящему десктопу |
| `apps/desktop/src-tauri/Cargo.toml` | крейт `codesage-desktop`: `tauri = 2`, `lto = true`, `strip = true` |
| `apps/desktop/src-tauri/src/main.rs` | окно Tauri: dev → `http://localhost:3000`, prod → локальный сервер приложения |
| `apps/desktop/src-tauri/tauri.conf.json` | идентификатор, окно, `beforeDevCommand`/`beforeBuildCommand`, ресурсы бандла |
| `apps/desktop/src-tauri/capabilities/default.json` | права окна `main`: только `core:default`, плагинов нет |
| `apps/desktop/src-tauri/build.rs` | `tauri_build::build()` |
| `apps/desktop/src-tauri/.gitignore` | игнор `target/`, `gen/schemas`, `icons` |

## apps/web — конфиги, скрипты, статика

| Файл | Что внутри |
|---|---|
| `apps/web/package.json` | все зависимости и app-скрипты (`dev`, `build`, `db:push`, `licenses:issue`, `keys:generate`, `test:cache`, `licenses:check`) |
| `apps/web/next.config.ts` | `outputFileTracingRoot` на корень монорепо, `outputFileTracingIncludes` для wasm и `.runtime/esbuild-wasm`, `transpilePackages: ["@codesage/content"]` |
| `apps/web/tsconfig.json` | алиасы `@/*` и `@codesage/content/*` (обязаны совпадать с vitest и next.config) |
| `apps/web/vitest.config.mts` | Vitest: `resolve.alias` для `@` и `@codesage/content/*` |
| `apps/web/eslint.config.mjs` | ESLint (flat config) для Next + TypeScript |
| `apps/web/drizzle.config.ts` | Drizzle Kit: читает `.env.local` из каталога приложения |
| `apps/web/components.json` | конфиг shadcn/ui для `components/ui/*` |
| `apps/web/empty.ts` | пустой модуль-заглушка (`export {}`) |
| `apps/web/scripts/sync-wasm.js` | копирует tree-sitter wasm, esbuild-wasm и Monaco в `public/` и `.runtime/` (зовётся из `dev`/`build`/`postinstall`) |
| `apps/web/scripts/patch-almostnode.js` | патч `almostnode` под наши пути воркера |
| `apps/web/scripts/check-licenses.mjs` | `licenses:check`: обход установленных `node_modules`, запрет GPL/AGPL/SSPL/BUSL/NC |
| `apps/web/scripts/generate-keys.ts` | `keys:generate`: организация + лицензия без владельца + пачка ключей-мест |
| `apps/web/scripts/licenses-issue.ts` | `licenses:issue`: ключ лицензии `CODESAGE-LIC-…` для покупателя |
| `apps/web/scripts/estimate-agent-cost.ts` | прикидка стоимости прогона агента в токенах и рублях (утилита, в продукт не входит) |
| `apps/web/scripts/test-cache.ts` | `test:cache`: хеши кэш-префиксов промптов, падает при изменении |
| `apps/web/scripts/download-node-mirror.js` | качает архив Node в `desktop-binaries/` (наследие старого каркаса десктопа) |
| `apps/web/scripts/setup-desktop-env.sh` | вспомогательный скрипт окружения десктопа (не собирался) |
| `apps/web/public/file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg` | заготовки из шаблона Next (в UI почти не используются) |
| `apps/web/public/images/` | иллюстрации лендинга: `hero-mentor.png`, `dev-agents.png`, `edu-classroom.png`, `business-suit.png`, `mentor-steps.png`, `pricing-crystals.png`, `security-shield.png`, `bg-grid.png` |

## src/app — страницы (App Router)

| Страница | Что внутри |
|---|---|
| `src/app/layout.tsx` | корневой layout: `<html lang="ru">`, `globals.css`, `ThemeBoot`, метаданные |
| `src/app/globals.css` | дизайн-токены темы, `.scroll-slim`, переменные `--lp-*` лендинга, утилиты Tailwind |
| `src/app/(app)/layout.tsx` | каркас приложения: сайдбар `AppNav` + контент, `LayoutProps<"/">` |
| `src/app/(app)/home/page.tsx` | `/home` — старт аккаунта: прогресс, классы, быстрые действия (`/app` редиректит сюда) |
| `src/app/(app)/project/page.tsx` | `/project` — воркспейс (полный или минималистичный по `workspace-mode`) |
| `src/app/(app)/project/new/page.tsx` | `/project/new` — создание проекта с нуля, импорт папки и демо |
| `src/app/(app)/projects/page.tsx` | `/projects` — список локальных проектов (`ProjectsPanel`) |
| `src/app/(app)/tasks/page.tsx` | `/tasks` — генератор личных задач и список сохранённых (Pro/Team/«Тестировщик») |
| `src/app/(app)/tasks/generated/[id]/solve/page.tsx` | `/tasks/generated/[id]/solve` — решение сгенерированной задачи в песочнице |
| `src/app/(app)/support/page.tsx` | `/support` — чат поддержки (FAQ → модель) |
| `src/app/(app)/profile/page.tsx` | `/profile` — аккаунт, `ProfilePanel` (тарифы `#plans`, активация ключей, лицензия) |
| `src/app/(app)/settings/page.tsx` | `/settings` — `SettingsPanel`: тема, редактор, режим воркспейса, настройки агента |
| `src/app/(app)/classes/page.tsx` | `/classes` — список классов (`ClassesPanel`) |
| `src/app/(app)/classes/[id]/page.tsx` | `/classes/[id]` — обзор класса: роли, участники, вкладки, последние задания |
| `src/app/(app)/classes/[id]/assignments/page.tsx` | `/classes/[id]/assignments` — все задания класса |
| `src/app/(app)/classes/[id]/assignments/new/page.tsx` | `/classes/[id]/assignments/new` — конструктор задания (форма + черновик от `/api/lessons/generate`) |
| `src/app/(app)/classes/[id]/keys/page.tsx` | `/classes/[id]/keys` — печать личных ключей «Имя → Ключ», остаток мест лицензии |
| `src/app/(app)/classes/[id]/reports/page.tsx` | `/classes/[id]/reports` — таблица студентов × задания (`ClassReports`) |
| `src/app/(app)/classes/[id]/dashboard/page.tsx` | `/classes/[id]/dashboard` — дашборд преподавателя (5 вкладок) |
| `src/app/(app)/classes/[id]/admin/page.tsx` | старый админ-вход класса: редиректит на конструктор задания |
| `src/app/(auth)/layout.tsx` | каркас входа/регистрации: одна колонка, без сайдбара |
| `src/app/(auth)/login/page.tsx` | `/login` — `AuthForm` |
| `src/app/(auth)/register/page.tsx` | `/register` — `AuthForm` в режиме регистрации |
| `src/app/(marketing)/layout.tsx` | каркас маркетинговых страниц (шапка/подвал классического лендинга) |
| `src/app/(marketing)/page.tsx` | `/` (старый лендинг) — реэкспорт страницы из `src/landing` |
| `src/app/(marketing)/business/page.tsx` | `/business` — сценарий «для бизнеса» |
| `src/app/(marketing)/how-it-works/page.tsx` | `/how-it-works` — как работает продукт |
| `src/app/(marketing)/pricing/page.tsx` | `/pricing` — тарифы |
| `src/app/(marketing)/security/page.tsx` | `/security` — безопасность и приватность |
| `src/app/landing/layout.tsx` | layout дополнительного лендинга `landing-v2` (шапка v2, `--lp-*`) |
| `src/app/landing/page.tsx` и `landing/{business,how-it-works,pricing,security,universities}/page.tsx` | однострочные реэкспорты `src/landing/pages/v2/*` |
| `src/app/__sw__.js/route.ts` | отдаёт service worker из `almostnode/next` (`Cache-Control: no-cache`) |

## src/app/api — роуты

| Роут | Что делает |
|---|---|
| `api/agent/chat/route.ts` | главный LLM-роут: контекст и кэш-префикс, SSE (`message`, `reasoning`, `tool_calls`, `usage`, `budget`, `truncated`, `loop_detected`, `done`), фильтр инструментов, квота, `403 tutor_only` |
| `api/agent/plan/route.ts` | общий план задачи: `ensure` один раз генерирует план и кладёт в KV, дописывает этапы новой задачи, когда прежние все закрыты (`isPlanExhausted` + `samePlanTask`), `advance`/`reset` модель не зовут |
| `api/agent/browser/route.ts` | DOM-агент: `mode: plan` и `mode: report` (два платных раунда на сценарий) |
| `api/agent/history/route.ts` | память диалога в KV: чтение и очистка истории |
| `api/mentor/chat/route.ts` | SSE-стрим наставника: уровень подсказки по попыткам, план сессии, `assignmentId` (квота не тратится) |
| `api/plan/next/route.ts`, `api/plan/step/route.ts` | учебный план: следующий шаг и отметка шага |
| `api/progress/route.ts` | XP, стрик и шаги в `learning_progress` |
| `api/project/analyze/route.ts` | анализ загруженных файлов: маскер, инъекции, скелет, серверная сессия |
| `api/lessons/generate/route.ts` | JSON-генерация задания/практики (`json_object`, thinking off, `LESSONS_RATE_LIMIT`) |
| `api/tasks/quota/route.ts` | доступ к генератору задач: `unlimited` для Pro/Team/«Тестировщика», иначе `403 task_generation_required` |
| `api/support/chat/route.ts` | бот поддержки: FAQ без модели, при промахе LLM + квота |
| `api/auth/register`, `login`, `logout`, `me` | регистрация, вход (сессия в cookie), выход, «кто я» + тариф |
| `api/billing/activate/route.ts` | единое поле активации: ключ лицензии, личный ключ ученика, токен тестировщика |
| `api/billing/license/route.ts` | лицензия владельца для профиля (`GET`) |
| `api/classes/route.ts` | список и создание классов (`canCreateClasses`, иначе `403 license_required`) |
| `api/classes/join/route.ts` | вход в класс по коду приглашения |
| `api/classes/[id]/route.ts` | обзор класса и участники |
| `api/classes/[id]/keys/route.ts` | личные ключи учеников: `GET` список, `POST` выдача (места лицензии, `409 no_seats`) |
| `api/classes/[id]/reports/route.ts` | таблица отчётов по всем студентам |
| `api/classes/[id]/dashboard/route.ts` | метрики дашборда преподавателя |
| `api/assignments/route.ts` | задания класса: список и создание (скрытые тесты только преподавателю) |
| `api/assignments/[id]/route.ts` | одно задание: чтение и правка преподавателем |
| `api/assignments/[id]/submission/route.ts` | сдача: скрытые тесты до записи, `422 tests_failed`, идемпотентность, `409 locked` |
| `api/assignments/[id]/submission/[submissionId]/route.ts` | полный отчёт сдачи (только преподавателю) |
| `api/github/connection/route.ts` | подключение PAT и отключение; наружу только логин и `auth: pat\|oauth` |
| `api/github/oauth/start`, `oauth/callback` | OAuth-вход кнопкой: `state` в HttpOnly-cookie, обмен `code` → токен |
| `api/github/push`, `pull` | git-мост по Git Data API (blob → tree → commit → ref), лимиты из `lib/github/repo.ts` |
| `api/github/repos/route.ts` | список `owner/repo` и создание репозитория (`auto_init: true`) |
| `api/github/pages/route.ts` | включение GitHub Pages (`build_type: workflow` или раздача ветки) |
| `api/github/runs/route.ts` | запуски Actions, артефакты свежего запуска, адрес Pages |
| `api/github/artifact/route.ts` | стрим zip артефакта по токену (ссылка «файл в чате») |
| `api/github/secrets/route.ts` | `PUT` секрета Actions: значение запечатывается на сервере, наружу только имя |
| `api/github/links/route.ts` | привязка «проект → `owner/repo` + ветка» (таблица `github_links`) |

## src/components — UI

### app/ — страницы аккаунта, классов, практики и поддержки

| Файл | Что внутри |
|---|---|
| `components/app/AppNav.tsx` | боковая навигация приложения: разделы, тема, вход/профиль |
| `components/app/HomeScreen.tsx` | содержимое `/home`: прогресс, стрик, тариф, последние проекты и классы |
| `components/app/PlanPanel.tsx` | тарифы и лицензии в `/profile#plans`: карточки `PLAN_CATALOG`, `INSTITUTION_CATALOG`, докупка, строка «Тестировщика» |
| `components/app/ProfilePanel.tsx` | профиль: вход, поле активации ключей, лицензия преподавателя, блок тарифов |
| `components/app/ProjectsPanel.tsx` | список локальных проектов: открыть, удалить, статус |
| `components/app/SettingsPanel.tsx` | настройки: тема, редактор, `workspace-mode`, настройки агента и автономность |
| `components/app/SupportChat.tsx` | чат поддержки: быстрые вопросы, отправка, лимит реплик |
| `components/app/TaskGenerator.tsx` | форма генерации личной задачи (сложность, язык, тема) → `/api/lessons/generate` |
| `components/app/TaskWorkspace.tsx` | решение задачи: файлы, `CodeEditor`, прогон тестов, XP за решение |
| `components/app/GeneratedTaskWorkspace.tsx` | обёртка для сгенерированной задачи по id из localStorage |
| `components/app/GeneratedTaskList.tsx` | список сохранённых сгенерированных задач |
| `components/app/CodeEditor.tsx` | простой редактор кода для практики (`textarea` + подсветка, на мобиле только чтение) |
| `components/app/ThemeBoot.tsx` | применяет тему из localStorage до гидрации, чтобы не мигало |

### auth/, chat/, ui/

| Файл | Что внутри |
|---|---|
| `components/auth/AuthForm.tsx` | форма входа/регистрации (почта, пароль, имя) |
| `components/auth/AuthStatus.tsx` | «кто я» в шапке: почта, тариф, выход |
| `components/chat/ChatComposer.tsx` | поле ввода чата (общее для агента и наставника): отправка, стоп, вложения |
| `components/chat/ChatMessages.tsx` | лента сообщений: «Размышления и шаги», «Рассуждения», рекомендации с «+», `role="log"` |
| `components/chat/MarkdownText.tsx` | безопасный рендер markdown (таблицы, код с кнопкой копирования), без `dangerouslySetInnerHTML` |
| `components/ui/button.tsx` | кнопка и `buttonVariants` (общие классы) |
| `components/ui/select-menu.tsx` | выпадающий список на Radix Select |

### classes/ — классы, задания, отчёты

| Файл | Что внутри |
|---|---|
| `components/classes/ClassesPanel.tsx` | список классов, создание, вход по коду приглашения |
| `components/classes/ClassDetail.tsx` | обзор класса: роль, участники, копирование кода, ссылки на разделы |
| `components/classes/ClassTabs.tsx` | вкладки класса: «Обзор / Задания / Отчёты / Студенты / Настройки» |
| `components/classes/ClassAssignments.tsx` | задания класса: список, статусы, переходы к сдаче и отчёту |
| `components/classes/AssignmentList.tsx` | карточки заданий (сроки, статусы сдач цветными плашками) |
| `components/classes/AssignmentComposer.tsx` | конструктор задания: поля формы, стартовые файлы, скрытые тесты, черновик от LLM |
| `components/classes/ClassKeys.tsx` | личные ключи учеников «Имя → Ключ», остаток мест лицензии |
| `components/classes/ClassReports.tsx` | таблица «студенты × задания», экспорт CSV/JSON |
| `components/classes/ClassDashboard.tsx` | дашборд преподавателя по `buildClassDashboard` |
| `components/classes/SubmissionReport.tsx` | полный отчёт сдачи: диалог наставника, попытки, результаты тестов, анти-чит |

### project/ — воркспейс: агент, наставник, план, GitHub

| Файл | Что внутри |
|---|---|
| `components/project/ProjectWorkspace.tsx` | вход в воркспейс: активная сессия → `ProjectSessionView`, иначе `ProjectImport` |
| `components/project/ProjectSessionView.tsx` | уровень сессии: держит `useAgentChat`, переключает полный и минималистичный режимы |
| `components/project/SessionBanners.tsx` | баннеры над воркспейсом: задание класса с кнопкой сдачи, результаты скрытых тестов, истёкшая сессия |
| `components/project/ProjectImport.tsx` | импорт папки/файлов (drag&drop), демо-проект, кнопка «Создать с нуля» |
| `components/project/NewProjectScreen.tsx` | отдельный маршрут `/project/new`: импорт, шаблоны, демо |
| `components/project/ProjectCreateDialog.tsx` | модалка «Создать с нуля»: список `PROJECT_TEMPLATES` |
| `components/project/AgentPanel.tsx` | чат агента: лента, композер, подтверждения, метры, «Стоп», «Повторить» |
| `components/project/MentorChat.tsx` | чат наставника (тот же `ChatComposer`/`ChatMessages`, свой контур) |
| `components/project/ChatTabs.tsx` | переключатель «Наставник / Агент» |
| `components/project/DiffCard.tsx` | карточка правки: дифф и «Применить / Отклонить» |
| `components/project/ToolApprovalList.tsx` | подтверждения изменяющих инструментов («Разрешить / Отклонить») |
| `components/project/PlanCanvas.tsx` | канвас «цель → этапы → результат» с fix-ветками |
| `components/project/PlanPanel.tsx` | панель шагов плана: типы (`read`/`debug`/`refactor`), подсказки, статусы |
| `components/project/BudgetMeter.tsx` | недельная квота: доля, предупреждение 80%, исчерпание, докупка |
| `components/project/UsageMeter.tsx` | расход токенов и оценка стоимости раундов (`lib/client/usage`) |
| `components/project/HistoryPanel.tsx` | история чекпоинтов: «откатить», список недавних изменений |
| `components/project/GithubPanel.tsx` | панель GitHub: вход (OAuth/PAT), репозиторий, push/pull, Pages, сборки, секрет, ссылка проекта |
| `components/project/SkeletonPanel.tsx` | скелет проанализированного проекта: модули, экспорты, импорты |

### workspace/ — редактор, файлы, терминал, предпросмотр

| Файл | Что внутри |
|---|---|
| `components/workspace/WorkspaceLayout.tsx` | полный режим: три панели с ресайзом, вкладки «Чат / Изменения / Терминал» |
| `components/workspace/WorkspaceMenuBar.tsx` | меню как в VS Code: файл, вид, «Команды», контур, автономность |
| `components/workspace/CommandPalette.tsx` | палитра команд (`Ctrl+K`) по `lib/client/commands` |
| `components/workspace/EditorPane.tsx` | редактор: вкладки, Monaco, диагностика, форматирование Prettier, работа на мобиле |
| `components/workspace/MonacoCodeEditor.tsx` | обёртка Monaco: модели, темы, маркеры, язык по пути |
| `components/workspace/FileTreePane.tsx` | дерево файлов, операции с файлами и папками, чекпоинты |
| `components/workspace/ProjectSearchPanel.tsx` | поиск и замена по проекту (`lib/client/project-search`) |
| `components/workspace/GraphPanel.tsx` | вкладка «Граф»: узлы и связи из `lib/ide/graph` |
| `components/workspace/PreviewPane.tsx` | предпросмотр в `iframe`, адресная строка, переключение desktop/mobile |
| `components/workspace/TerminalPane.tsx` | мини-терминал поверх VFS (`lib/ide/shell`), подсказки по командам |
| `components/workspace/SplitHandle.tsx` | перетаскиваемая граница панелей (сохранение ширины) |
| `components/workspace/MinimalWorkspace.tsx` | минималистичный режим: поле задачи, вложения, сворачиваемые панели |
| `components/workspace/MinimalComposer.tsx` | единое поле задачи минималистичного режима (агент/наставник, вложения) |
| `components/workspace/MinimalEditorDock.tsx` | выдвижной редактор слева: файлы, ветки, `EditorPane` |

## src/hooks

| Файл | Что внутри |
|---|---|
| `hooks/use-ide-engine.ts` | движок воркспейса для React: VFS, git, предпросмотр, автосохранение, `syncEngine`, `autoCheckpoint` |
| `hooks/use-agent-chat.ts` | чат агента: стрим, инструменты, патчи, подтверждения, шаги плана, история в localStorage; чистые правила хода — в `lib/client/agent-turn.ts` |
| `hooks/use-assignment-submission.ts` | сдача задания класса: снимок файлов, отчёт наставника, анти-чит, блокировка пересдачи |
| `hooks/use-mentor-chat.ts` | чат наставника: SSE, токены, `appendMentorTurn` в отчёт сдачи |
| `hooks/use-browser-agent.ts` | запуск DOM-агента: план → `runBrowserPlan` → отчёт |
| `hooks/use-plan.ts` | общий план из KV: загрузка, `advance`, `reset` |
| `hooks/use-assignment-monitor.ts` | анти-чит режима задания: время, вставки, копирования |
| `hooks/use-project-analyze.ts` | отправка файлов на `/api/project/analyze` и сохранение сессии |

## src/landing — лендинг (два стиля)

Лендинг не импортирует `@/lib/ide/*`, `@/components/project/*` и `@/lib/server/*`; стили — `--lp-*`
и класс `.landing-v2` в `globals.css`.

| Файл | Что внутри |
|---|---|
| `landing/README.md` | как устроены два стиля, где тексты и как добавить страницу |
| `landing/content.ts` | весь текст и данные лендинга: статистика, фичи, потоки, таблицы тарифов, FAQ |
| `landing/style-switch.ts` | выбор стиля `classic`/`v2` (localStorage + переопределение через запрос) |
| `landing/components/chrome/Header.tsx`, `HeaderNav.tsx`, `Footer.tsx` | общая шапка/подвал обоих стилей |
| `landing/components/chrome/ThemeToggle.tsx` | переключатель темы сайта (`codesage:theme`, класс `dark`) |
| `landing/components/chrome/StyleSwitch.tsx` | кнопка переключения стиля лендинга |
| `landing/components/classic/Hero.tsx` | первый экран классического стиля |
| `landing/components/classic/Features.tsx` | блок возможностей продукта |
| `landing/components/classic/ProblemSolution.tsx` | «проблема → решение» |
| `landing/components/classic/DataFlow.tsx` | схема потока данных (кто что считает) |
| `landing/components/classic/PricingTeaser.tsx` | тизер тарифов со ссылкой на `/pricing` |
| `landing/components/classic/SecurityTeaser.tsx` | тизер безопасности со ссылкой на `/security` |
| `landing/components/classic/Faq.tsx` | частые вопросы классического стиля |
| `landing/components/v2/Hero.tsx`, `Nav.tsx`, `Footer.tsx` | шапка, навигация и подвал `landing-v2` |
| `landing/components/v2/Card.tsx`, `Section.tsx`, `Reveal.tsx`, `Icon.tsx` | примитивы v2: карточка, секция, появление при скролле, иконки |
| `landing/components/v2/Cta.tsx`, `Faq.tsx`, `FlowTabs.tsx`, `ComparisonTable.tsx`, `PricingCards.tsx` | секции v2: призыв, вопросы, вкладки потоков, сравнение, тарифы |
| `landing/pages/classic/home.tsx`, `business.tsx`, `how-it-works.tsx`, `pricing.tsx`, `security.tsx` | страницы классического стиля |
| `landing/pages/v2/home.tsx`, `business.tsx`, `how-it-works.tsx`, `pricing.tsx`, `security.tsx`, `universities.tsx` | страницы `landing-v2` (включая `/landing/universities`) |

## src/lib/billing — тарифы, квоты, лицензии

| Файл | Что внутри |
|---|---|
| `lib/billing/catalog.ts` | `PLAN_CATALOG` (цены, квоты, подписи), `TOKEN_TOP_UP`, `INSTITUTION_CATALOG`, `institutionQuote`, `planEntry`, `formatPlanPrice` |
| `lib/billing/plan.ts` | `budgetPlanFromDb`/`budgetPlanFromLicense`, `planLabel`, `canGenerateTasks`, `isUnlimitedIdentity` |
| `lib/billing/institution.ts` | `canCreateClasses(plan, hasActiveLicense)`, `FREE_LICENSE_*`, `freeLicenseTemplate`, `isActiveClassLicense` |
| `lib/billing/key-code.ts` | генерация кодов: личный ключ `CODESAGE-XXXX-XXXX`, ключ лицензии `CODESAGE-LIC-…` |
| `lib/billing/license-logic.ts` | погашение ключей: `activateLicenseKey`, `activateLicenseClaim`, `activateTesterToken`, `LicenseError` |
| `lib/billing/tester-token.ts` | `isTesterToken`: список `CODESAGE_TESTER_TOKENS` из env |
| `lib/billing/pricing.ts` | `RUB_PER_YUAN`, `MARKUP`, `isPeakTime`, `calculateRoundCost` — оценка стоимости раунда |

## src/lib/classes — логика классов и заданий (чистые функции)

| Файл | Что внутри |
|---|---|
| `lib/classes/logic.ts` | валидация названия/описания класса, кода приглашения, имени ключа (`validateKeyLabel`) |
| `lib/classes/assignment-logic.ts` | правила формы задания: `ASSIGNMENT_STACKS`, лимиты, пути файлов, анти-оффтоп |
| `lib/classes/dashboard.ts` | `buildClassDashboard`: метрики дашборда преподавателя без обращения к БД |
| `lib/classes/test-results.ts` | разбор отчёта сдачи: `parseSubmissionReport`, `summarizeHiddenTests`, `firstTestFailure` |
| `lib/classes/module-resolver.ts` | резолв модулей в проверяемом коде (`resolveModuleRequest`) |
| `lib/classes/anti-cheat.ts` | `buildAntiCheatSummary`: быстрая сдача, большие вставки — сигналы, не блокировка |
| `lib/classes/report-export.ts` | `toCsv` (BOM), `downloadText` — экспорт отчётов |
| `lib/classes/task-generation.ts` | списки сложностей/языков/тем и валидация сгенерированного задания |

## src/lib/github, lib/sandbox, lib/support

| Файл | Что внутри |
|---|---|
| `lib/github/repo.ts` | правила путей и лимиты GitHub: `isPushablePath`, `MAX_PUSH_FILES/BYTES`, `isWorkflowFilePath`, `parseRepoRef`, `normalizeRepoName` |
| `lib/sandbox/generated-run.ts` | браузерный прогон тестов сгенерированной задачи (`esbuild-wasm`) |
| `lib/sandbox/practice-bundle.ts` | сборка бандла для практики: точка входа + тесты |
| `lib/support/knowledge.ts` | `SUPPORT_FAQ`, `matchFaq`, `SUPPORT_QUICK_QUESTIONS`, `SUPPORT_SYSTEM_PROMPT`, лимиты истории |
| `lib/support/chat.ts` | `parseSupportMessages`, `faqAnswer` — разбор истории и ответ без модели |

## src/lib/client — состояние UI и клиентские вызовы

| Файл | Что внутри |
|---|---|
| `lib/client/agent-plan.ts` | общий план: снапшот, подписка, `ensureAgentPlan`/`advanceAgentPlan`/`resetAgentPlan` через `/api/agent/plan` |
| `lib/client/agent-report.ts` | `appendAgentTurn`/`appendMentorTurn` — запись ходов и попыток в отчёт сдачи |
| `lib/client/agent-session.ts` | контур (`loadContour`/`saveContour`) и удалённая история диалога (`/api/agent/history`) |
| `lib/client/agent-settings.ts` | настройки агента в localStorage: `autoApproveEdits/Commands/Tools`, `autonomous`, `PUBLISH_TOOLS` |
| `lib/client/work-plan.ts` | локальный план текущего запроса: шаги, ветки, `getWorkPlanDigest` |
| `lib/client/agent-turn.ts` | чистые части хода агента: `toPlanStepContext`, `currentPlanStepContext`, `remainingPlanSteps`, `proposedPatches`, `finalAgentText`, `toolEventDetail`, `DEFAULT_PATCH_FILE`, `MUTATING_TOOL_NAMES` |
| `lib/client/chat-storage.ts` | история чата в localStorage (`codesage:chat:<kind>:<sessionId>`) |
| `lib/client/chat-events.ts` | `groupChatEvents` — группировка событий чата для ленты |
| `lib/client/chat-tab.ts` | активная вкладка чата «Наставник / Агент» |
| `lib/client/sse.ts` | разбор SSE по кускам: `parseSseBlock`, `drainSse` |
| `lib/client/browser-agent.ts` | запрос плана и отчёта DOM-агента (`requestBrowserPlan/Report`) |
| `lib/client/markdown.ts` | парсер markdown (`parseMarkdown`, `parseInline`): блоки, таблицы, инлайн-стили |
| `lib/client/patch-apply.ts` | применение одной правки в VFS (`applyPatchEntry`) |
| `lib/client/progress.ts` | прогресс (XP, стрик, шаги): локальный кэш + синхронизация с `/api/progress` |
| `lib/client/usage.ts` | токены и стоимость: `DEEPSEEK_PRICING`, `addUsage`, `cacheHitRate`, `estimateCostUsd`, форматтеры |
| `lib/client/github.ts` | клиент `/api/github/*`: подключение PAT/OAuth, push/pull, репозитории, Pages, сборки, секреты |
| `lib/client/github-links.ts` | привязка «проект → репозиторий»: localStorage + `/api/github/links` + событие `codesage:github-link` |
| `lib/client/auth.ts` | кэш «кто я»: `fetchMe`, `setCachedMe`, `invalidateMe` |
| `lib/client/assignments.ts` | задания класса для клиента (`fetchClass`, `fetchAssignments`, `STACK_LABEL`) |
| `lib/client/classes.ts` | список классов (`fetchClasses`) |
| `lib/client/class-keys.ts` | личные ключи класса: список и выдача (`fetchClassKeys`, `createClassKey`) |
| `lib/client/generated-tasks.ts` | сгенерированные задачи в localStorage (`saveGeneratedTask`, `listGeneratedTasks`, `generatedTaskToTask`) |
| `lib/client/projects.ts` | список локальных проектов (`codesage:project-meta:*`), миграция старого ключа |
| `lib/client/session-storage.ts` | серверная сессия анализа проекта: снапшот, подписка, `readProjectEnvelope` |
| `lib/client/project-source.ts` | источник проекта (папка/FSA или localStorage) и подписка |
| `lib/client/project-files.ts` | чтение файлов из `<input>` и drag&drop, лимиты `MAX_FILES`/`MAX_FILE_BYTES` |
| `lib/client/project-rules.ts` | чтение `AGENTS.md`, `HARDCODE.md`, `.codesage/rules.md` из песочницы |
| `lib/client/project-search.ts` | поиск и замена по файлам проекта (`searchProjectFiles`, `replaceInProjectFiles`) |
| `lib/client/skeleton-refresh.ts` | пересчёт скелета после правок (`refreshProjectSkeleton`) |
| `lib/client/project-templates.ts` | `PROJECT_TEMPLATES` и `buildTemplateProject`: лендинг, React+TS, TS, JS, HTML, Python |
| `lib/client/project-templates-apps.ts` | шаблоны `empty`, `tg-bot-chat`, `tg-bot-app`, `apk` (с `.github/workflows`) |
| `lib/client/project-template-styles.ts` | `STARTER_STYLES` — стартовые классы и токены для шаблонов |
| `lib/client/demo-project.ts` | синтетический демо-проект с намеренными дефектами для песочницы и наставника |
| `lib/client/commands.ts` | реестр команд палитры: `ACTION_COMMANDS`, `fileCommands`, `buildCommands`, `filterCommands` |
| `lib/client/editor-tabs.ts` | открытые вкладки редактора (localStorage + подписка) |
| `lib/client/editor-settings.ts` | настройки редактора: шрифт, таб, minimap |
| `lib/client/editor-language.ts` | язык Monaco по расширению файла |
| `lib/client/editor-diagnostics.ts` | диагностика отсутствующих внешних пакетов, заглушка типов React |
| `lib/client/editor-state.ts` | активный код для внешних панелей (`setActiveCode`, `getActiveCode`) |
| `lib/client/format.ts` | lazy Prettier: `prettierParserForPath`, `formatSource` |
| `lib/client/theme.ts` | тема сайта (`codesage:theme`, класс `dark`), подписка и `applyTheme` |
| `lib/client/workspace-layout.ts` | ширины панелей и вкладки воркспейса (`PANE_LIMITS`, `clampLayout`, `setPaneWidth`) |
| `lib/client/workspace-mode.ts` | режим воркспейса `full`/`minimal` (`workspace-mode` в localStorage) |
| `lib/client/plural.ts` | русские множественные формы (`pluralRu`, `filesLabel`, `changesLabel`) |

## src/lib/core — чистое ядро

### core/agent — агент, планы, защиты

| Файл | Что внутри |
|---|---|
| `core/agent/runner.ts` | `runAgent`: цикл раундов, батчи инструментов, патчи, шаги общего плана, `MAX_GRAPH_CONTEXT_CHARS` |
| `core/agent/request.ts` | `requestAgent`: один POST `/api/agent/chat` со `stream: true`, чтение SSE до `done`, итог + `usage`; поток без `done` помечается `interrupted` |
| `core/agent/tool-runner.ts` | guard'ы батча: `readPaths` (ключ `readKey(path, readPageKey)`), `catPaths`, preview/snapshot без правок, `MAX_RUN_COMMITS`, `forgetFileReads`, `forgetCatPath`; повтор чтения, `file_read_ceiling` и повтор `cat` — `loopBlocked` (считаются recovery); успешный инструмент и публикация в GitHub отмечаются в `StepState` |
| `core/agent/tool-args.ts` | разбор аргументов вызова: только полный JSON-объект, `MIN_FILE_CONTENT_CHARS`, `MAX_FILE_CHUNK_CHARS` (только `overwrite`/`append`), `oversizedFileMessage` |
| `core/agent/tool-call-stream.ts` | `ToolCallAccumulator`: дельты tool_calls без парсинга, `finalize()` после `finish_reason` |
| `core/agent/tool-events.ts` | `notifyTool` — проброс tool-событий наружу |
| `core/agent/history.ts` | `ContextPolicy` (`trimMessage`, «обрезано: показано M из N»), `dedupeFileReads`, `needsThinkingFallback`, `appendHistoryTurn` (память хода с результатами инструментов), `MAX_MESSAGE_REASONING_CHARS` |
| `core/agent/plan-events.ts` | `PLAN_STEP_DONE_EVENT`: событие «шаг общего плана выполнен» для живого канваса |
| `core/agent/memory.ts` | `compressHistory` — сжатие истории диалога (`COMPACT_TRIGGER`) |
| `core/agent/account-memory.ts` | долговременные факты аккаунта в KV (`ACCOUNT_MEMORY_PREFIX`, лимиты, формат блока) |
| `core/agent/project-rules.ts` | правила проекта: `PROJECT_RULE_FILES`, `sanitizeProjectRules`, `injectProjectRules` (третье system-сообщение) |
| `core/agent/github-context.ts` | GitHub в динамическом контексте: `GITHUB_CONTEXT_PREFIX`, `formatGithubContextBlock`, `injectGithubContext` (`@login` из KV и привязка проекта из `github_links`) |
| `core/agent/loop-guard.ts` | детекторы петель (thinking/semantic/output), stagnation по Jaccard, tool-call loop, `MAX_FILE_READS_PER_PATH`, `MAX_REPEAT_READ_ROUNDS`, `MAX_LOOP_RECOVERIES`, тексты recovery |
| `core/agent/action-guard.ts` | лимиты reasoning, `MAX_ACTION_RETRIES`, `MAX_TRUNCATION_RETRIES`, `MAX_STREAM_INTERRUPTS`, сообщения «сначала сделай» и «поток оборвался» |
| `core/agent/step-state.ts` | `StepState`: флаги шага, счётчики мутаций, коммитов, петель и повторов чтения (`observeReasoning`, `recordToolSignature`, `recordLoopRecovery`, `recordRepeatRead`), `succeededTools` и `streamInterrupts` |
| `core/agent/step-requirements.ts` | «шаг правда выполнен»: `requiredToolsForStep`, `missingStepTools`, `stepNeedsProductiveWork`, `EXTERNAL_ACTION_TOOLS`, `PRODUCTIVE_STEP_TOOLS` |
| `core/agent/reminders.ts` | формулировки напоминаний и контекст шага плана для модели (`buildMissingToolsReminder`, `missingToolsErrorMessage`) |
| `core/agent/patches.ts` | применение правок: `applyOnePatch`, `applyPatches`, `consumeLivePatches` |
| `core/agent/planner.ts` | локальный план запроса: `generateRealtimePlan`, `buildWorkPlan`, `planDigest`, `getNextStep` |
| `core/agent/plan-generator.ts` | общий план: `PLAN_SYSTEM_PROMPT`, `MAX_GENERATED_STEPS`, `MAX_SUBSTEPS`, `parsePlanStepsContent`, `generateSmartPlan` |
| `core/agent/global-plan.ts` | представление общего плана из KV: `agentPlanView` (`goal`, `steps`, `currentStep`, `progress`), `normalizePlanTask`/`samePlanTask` |
| `core/agent/preflight.ts` | контракт «предполётной» сводки (`PreflightResult`): ошибки и самые тяжёлые файлы для планера |
| `core/agent/budget.ts` | недельная квота: `billableTokens`, `DEFAULT_BUDGET_LIMITS`, `UNLIMITED_WEEKLY_TOKENS`, `TESTER_WEEKLY_TOKENS`, `BUDGET_WARNING_SHARE` |
| `core/agent/design-guide.ts` | `VISUAL_DESIGN_GUIDE` — свод правил визуала для `create_file` |
| `core/agent/browser-prompts.ts` | промпты DOM-агента: `BROWSER_PLAN_SYSTEM`, `BROWSER_REPORT_SYSTEM`, сборка промптов |
| `core/agent/suggestions.ts` | `buildFollowUpSuggestions` — кнопки-рекомендации после ответа |
| `core/agent/tutor-logic.ts` | наставник: `hintLevelForAttempts`, `buildStudentDynamicPrompt`, `MAX_STUDENT_CODE_CHARS` |

### core/ — контуры, контекст, диффы, форматы, маскер, LLM

| Файл | Что внутри |
|---|---|
| `core/profiles/registry.ts` | контуры как данные: `CONTOURS`, `getProfile`, `filterTools`, `isToolAllowed`, `resolveAutonomous`, `supportsAutonomy` |
| `core/profiles/instruction.ts` | `buildSystemInstruction` (второй system-месседж), `buildMentorInstruction`, `buildSystemMessages`, `enforceSystemMessages` |
| `core/profiles/access.ts` | `isTutorOnlyContext`, `isAgentAvailable`, `TUTOR_ONLY_MESSAGE` |
| `core/profiles/assignment.ts` | `withAssignmentPolicy`: терминал и коммиты выключены, `create_file` по флагу, патчи только в файлах задания |
| `core/profiles/types.ts` | `CONTOUR_IDS`, `ALL_TOOL_NAMES`, типы профилей |
| `core/profiles/index.ts` | реэкспорт публичного API профилей |
| `core/context/builder.ts` | `buildContext`: скелет, память, история, политика контекста |
| `core/context/cache-prefix.ts` | `buildCachePrefix`: первый system-месседж (неизменяемый инвариант) |
| `core/llm/client.ts` | вызов DeepSeek: `askAgentStream` (SSE + tool_calls), `askMentorStream`, `agentMaxTokens()` (`AGENT_MAX_TOKENS`) |
| `core/formats.ts` | реестр форматов: `WORKSPACE_FORMATS`, `CODE_EXTENSIONS`, `WORKSPACE_EXTENSIONS`, `PROJECT_IMPORT_EXTENSIONS`, `loaderForPath` |
| `core/paths.ts` | отбор путей: `IGNORED_SEGMENTS`, `isIgnoredPath`, `isGeneratedAssetPath`, `isAnalysisExcludedPath` |
| `core/pipeline.ts` | `processProject`: анализ загруженных файлов (маскер, инъекции, скелет, валидация) |
| `core/config.ts` | `CORE_CONFIG` — размеры и лимиты ядра |
| `core/types.ts` | общие типы ядра: сессия, план, скелет, диффы |
| `core/masker/masker.ts` | `maskSource` — маскер L1: секреты и PII до отправки в модель |
| `core/masker/patterns.ts` | `matchSecretName`, `matchPii` — шаблоны секретов и персональных данных |
| `core/masker/entropy.ts` | `shannonEntropy` — энтропия для поиска случайных токенов |
| `core/masker/hash.ts` | `sha256Hex` — хеши для плейсхолдеров маскера |
| `core/parser/parser.ts` | tree-sitter: `initParser`, `detectLanguage`, `parseSource` |
| `core/skeleton/extractor.ts` | `extractModule`: сигнатуры модуля (экспорты, классы, функции) |
| `core/skeleton/formatter.ts` | `formatSkeleton`: скелет проекта в компактный текст для контекста |
| `core/diff/parser.ts` | `parseAIResponse`: текст модели → ответ + блоки `SEARCH/REPLACE` |
| `core/diff/applier.ts` | `applyPatch`, `findPatchRange` — точное и нестрогое применение правки |
| `core/diff/stream.ts` | `PatchStreamTracker`, `patchKey` — потоковый разбор правок по `>>>>>>> REPLACE` |
| `core/diff/view.ts` | `toDiffLines`, `toPatchViews`, `patchSummary` — представление для UI |
| `core/injection/detector.ts` | поиск инъекций в загруженном коде |
| `core/injection/patterns.ts` | `findInjectionPattern`, `isScriptLike` — набор шаблонов инъекций |
| `core/auth/validation.ts` | `validateEmail`, `validatePassword`, `validateName`, `normalizeEmail` |
| `core/auth/session-token.ts` | `createSessionToken`, `hashSessionToken`, cookie сессии (`SESSION_COOKIE`, `SESSION_TTL_SEC`) |
| `core/plan/index.ts` | публичный API плана: реэкспорты прогресса и репозитория |
| `core/plan/progress.ts` | `levelFromXp`, `touchStreak`, `mergeProgress`-хелперы, `XP_PER_LEVEL`, `EMPTY_PROGRESS` |
| `core/plan/repository.ts` | ключи KV плана, `hintLevelFor`, `planStepsFromUnit`, `AGENT_PLAN_KEY_PREFIX`, `isPlanExhausted`, `appendGenerated` (этапы новой задачи) |
| `core/validation/validator.ts` | `validateCode` — проверка кода до/после правки |
| `core/validation/result.ts` | `valid`, `invalid` — конструкторы результата проверки |
| `core/__fixtures__/{clean-react,malicious,masked-project}` | фикстуры для тестов пайплайна и маскера (только `.gitkeep`) |

## src/lib/ide — песочница, инструменты, git, предпросмотр

| Файл | Что внутри |
|---|---|
| `lib/ide/engine.ts` | движок воркспейса: связывает VFS, компилятор, git, предпросмотр и анализ |
| `lib/ide/vfs.ts` | `VirtualFileSystem` поверх `memfs`: чтение/запись/удаление/переименование, подписки |
| `lib/ide/vfs-path.ts` | `normalizeVfsPath` — единственная нормализация путей VFS (её берут `vfs.ts` и `shell.ts`) |
| `lib/ide/compiler.ts` | сборка через `esbuild-wasm` (browser-сборка), `BuildResult`; React/react-dom — внешние модули `previewCdnUrl` |
| `lib/ide/build-result.ts` | контракт `BuildResult { js, css }` |
| `lib/ide/preview-entry.ts` | `detectPreviewEntry`: JS/TS → esbuild, HTML → инлайн, CSS-only → образец, Python → Pyodide |
| `lib/ide/preview-cache.ts` | кэш предпросмотра: `previewCacheKey` (отпечаток файлов), `PreviewCache` (LRU, `PREVIEW_CACHE_LIMIT = 6`) |
| `lib/ide/preview-cdn.ts` | CDN предпросмотра: `PREVIEW_CDN`, `PREVIEW_REACT_VERSION`, `previewCdnUrl` (закреплённая версия — браузер кэширует модули сам) |
| `lib/ide/runtime.ts` | среда предпросмотра: почти-Node рантайм для собранного кода, HTML-обёртка с `preconnect`/`modulepreload` |
| `lib/ide/resolve.ts` | резолв импортов внутри проекта для сборки |
| `lib/ide/persistence.ts` | снимки проекта в localStorage (`codesage:project:<sessionId>`, дебаунс 700 мс) |
| `lib/ide/folder-access.ts` | File System Access API: папка на диске, чтение и запись |
| `lib/ide/git-engine.ts` | git песочницы (isomorphic-git): коммиты, чекпоинты, `restore`, ветки, `status` |
| `lib/ide/graph.ts` | граф импортов и вызовов, impact-анализ, `GRAPH_MAX_FILES/EDGES` |
| `lib/ide/index/symbols.ts` | индекс символов по содержимому файла (`findSymbols`, кэш, `SYMBOL_FILES_LIMIT`) |
| `lib/ide/shell.ts` | мини-терминал поверх VFS: `SHELL_COMMANDS`, `SHELL_CAPABILITIES`, `COMMAND_HINTS`, `catTarget`, `unsupportedShellSyntax` |
| `lib/ide/file-page.ts` | страница файла (`FILE_PAGE_CHARS = 6 000`): `takeFilePage`, `filePageNote`, `isWholeFile`, `countTextLines`; чтение по строкам `takeLineRange`/`lineRangeNote`; ключи `readPageKey` (`offset`/`L10-40`/`outline`/`symbol:x`) и `readKey` |
| `lib/ide/file-outline.ts` | оглавление файла без tree-sitter: `outlineFile`, `formatFileOutline`, `readSymbolFragment`, `symbolBlockEnd`, `OUTLINE_MAX_ENTRIES`/`OUTLINE_MAX_CHARS` |
| `lib/ide/types.ts` | типы песочницы: файлы, результаты сборки, ошибки, события |
| `lib/ide/zip-export.ts` | ZIP-выгрузка проекта (`fflate`), без `.env`/`.git`/`node_modules` |

### ide/tools — инструменты агента

| Файл | Что внутри |
|---|---|
| `lib/ide/tools/index.ts` | `TOOLS`: описания и JSON-схемы всех инструментов |
| `lib/ide/tools/executor.ts` | исполнение вызова в песочнице, guard'ы (`looksLikePatch` и др.), маршрутизация по имени |
| `lib/ide/tools/fs.ts` | `read_file` (со страницами `offset`/`limit`), `create_file`, `append_file`, `delete_file` |
| `lib/ide/tools/search.ts` | `search_code` по VFS (8 файлов, 4 строки, 2 000 символов) |
| `lib/ide/tools/symbols.ts` | `find_symbol` по индексу символов |
| `lib/ide/tools/graph.ts` | `get_dependency_graph`, `get_call_graph`, `get_impact_analysis` |
| `lib/ide/tools/browser.ts` | `start_preview`, `browser_snapshot` (включая `device: desktop\|mobile`) |
| `lib/ide/tools/terminal.ts` | `run_terminal_command`; описание собирается из `SHELL_COMMANDS` и `SHELL_CAPABILITIES` |
| `lib/ide/tools/git.ts` | `git_init`, `git_commit`, `git_status`, `git_log` |
| `lib/ide/tools/github.ts` | `github_create_repo`, `github_push`, `github_enable_pages`, `github_set_secret`, `github_check_build` |
| `lib/ide/tools/file-guards.ts` | `looksLikePatch`, `isPlaceholderContent` — проверки содержимого файла |

### ide/browser и ide/workers — DOM-агент и воркер сборки

| Файл | Что внутри |
|---|---|
| `lib/ide/browser/protocol.ts` | протокол DOM-агента: `MAX_PLAN_STEPS`, `SNAPSHOT_MAX_CHARS`, `STEP_MAX_CHARS`, типы шагов |
| `lib/ide/browser/bridge.ts` | `postMessage`-мост между воркспейсом и `iframe` предпросмотра |
| `lib/ide/browser/snapshot.ts` | снимок DOM (первая строка — `viewport: W×H`) |
| `lib/ide/browser/plan.ts` | проверка и нормализация плана сценария |
| `lib/ide/browser/run.ts` | `runBrowserPlan`: исполнение `click`/`type`/`assert` в предпросмотре |
| `lib/ide/browser/preview-script.ts` | скрипт, который вставляется в предпросмотр для связи с мостом |
| `lib/ide/workers/wasm.worker.ts` | веб-воркер: esbuild-wasm, tree-sitter, сборка и индекс символов |
| `lib/ide/workers/client.ts` | клиент воркера: `postMessage` с сопоставлением запросов и ответов |
| `lib/ide/workers/protocol.ts` | типы сообщений воркера |
| `lib/ide/workers/symbols.ts` | вычисление индекса символов внутри воркера |

## src/lib/server — только сервер (ключи, KV, БД, роуты)

| Файл | Что внутри |
|---|---|
| `lib/server/kv.ts` | `KvStore`: Upstash REST (`get/set/del/incr` через `INCRBY`) и память как фолбэк |
| `lib/server/rate-limit.ts` | `safeCheckRateLimit` (INCRBY по ключу окна) и `checkRateLimit` — фолбэк и тесты |
| `lib/server/token-budget.ts` | `safeReadBudget`/`safeChargeBudget`: недельная квота токенов и её списание |
| `lib/server/task-quota.ts` | квота генератора задач: `safeReadTaskQuota`, `consumeTaskQuota`, `refundTaskQuota` |
| `lib/server/auth.ts` | `getSessionUser`, `budgetActor`, `withUnlimitedPlan`, `GUEST_PLAN` |
| `lib/server/session.ts` | сессии в Postgres: `createSession`, `findSessionUser`, `deleteSession`, `pruneSessions` |
| `lib/server/session-store.ts` | `SessionEnvelope`/`SessionData`: обёртка хранения сессии и восстановления (`getOrRestoreSession`) |
| `lib/server/password.ts` | хеширование и проверка пароля (scrypt) |
| `lib/server/api-errors.ts` | `readJson`, `tooManyRequests`, `databaseUnavailable`, `isUniqueViolation` |
| `lib/server/chat-store.ts` | память диалога в KV: история ходов, факты аккаунта, дайджест плана, лимиты хранения |
| `lib/server/plan-store.ts` | репозитории плана: `getPlanRepository` (учебный) и `getAgentPlanRepository` (общий план) |
| `lib/server/progress.ts` | `readProgress`, `saveProgress`, `recordStep`, `mergeAndSave` в `learning_progress` |
| `lib/server/classes.ts` | классы: `listMyClasses`, `getMyClass`, `createClass`, `joinClass`, `hasClassLicense`, `getClassRole`, `ClassError` |
| `lib/server/licenses.ts` | лицензии: `listOwnedLicenses`, `activeOwnedLicense`, `ensureOwnedLicense`, личные ключи и места |
| `lib/server/assignments.ts` | задания и сдачи: создание, сдача (скрытые тесты до записи), отчёт, `AssignmentError` |
| `lib/server/hidden-tests.ts` | проверщик скрытых тестов: `esbuild-wasm` + `node:vm` с таймаутом (только сервер) |
| `lib/server/test-prelude.ts` | `TEST_PRELUDE` — мини-`expect` внутри `node:vm` для скрытых тестов |
| `lib/server/github.ts` | GitHub-мост: токен в KV, `getGithubStatus`, `connectGithub`, `disconnectGithub`, push/pull, repos, Pages, runs, artifact; ветка читается `GET /git/ref/heads/…`, обновляется `PATCH /git/refs/heads/…` (пути не объединять — на `ref` GitHub отвечает 404) |
| `lib/server/github-oauth.ts` | OAuth App: `state`-cookie, обмен `code` → токен, scope `workflow` |
| `lib/server/github-secret.ts` | `setGithubSecret`, `sealSecretValue` (libsodium `crypto_box_seal`), валидация имени и значения |
| `lib/server/github-links.ts` | привязки «проект → `owner/repo` + ветка» в таблице `github_links` (`MAX_LINKS`), `findGithubLink` для контекста агента |

## src/db, src/types, утилиты

| Файл | Что внутри |
|---|---|
| `db/index.ts` | `getDb()` — ленивый клиент Drizzle (`neon-http`), только серверные модули |
| `db/schema.ts` | схема: `users`, `sessions`, `learning_progress`, `classes`, `class_members`, `assignments`, `submissions`, `organizations`, `org_licenses`, `license_keys`, `activation_keys`, `github_links` + `relations()` |
| `types/agent.ts` | клиентские типы агента: сообщения, tool-события, элементы чата |
| `types/api.ts` | типы ответов API: `/api/auth/me`, план, прогресс |
| `lib/utils.ts` | `cn` и мелкие хелперы классов |

## packages/content — @codesage/content

| Файл | Что внутри |
|---|---|
| `content/curriculum/types.ts` | типы маршрута: юнит, шаг, проверка |
| `content/curriculum/units.ts` | сам маршрут «Отладка JavaScript в чужом проекте» (юниты × шаги) |
| `content/curriculum/index.ts` | публичный API маршрута (`units`, хелперы) |
| `content/tasks/types.ts` | типы задач: категории, важность, `TestResult` |
| `content/tasks/index.ts` | справочники задач: `categoryLabels`, `severityLabels`, `taskStepKey`, `taskXp`, `TASK_XP` |
| `content/tutor/hints.ts` | уровни подсказок 1–5, `FREE_ATTEMPTS` |
| `packages/content/package.json`, `tsconfig.json` | пакет `@codesage/content` (исходники TS, без сборки) |

## Тесты — 114 файлов Vitest (`__tests__`)

Тест лежит рядом с модулем, который проверяет; `npm test` из `apps/web` (или `pnpm test` из корня).
Полный список файлов по папкам (имя файла = тестируемый модуль, кроме отдельно названных):

- `landing/__tests__/` — `style-switch` (1)
- `lib/billing/__tests__/` — `institution`, `key-code`, `license-logic`, `plan`, `pricing`, `tester-token` (6)
- `lib/classes/__tests__/` — `anti-cheat`, `assignment-logic`, `dashboard`, `logic`, `module-resolver`, `report-export`, `task-generation`, `test-results` (8)
- `lib/client/__tests__/` — `agent-report`, `agent-settings`, `chat-events`, `chat-storage`, `chat-tab`, `commands`, `editor-core` (вкладки/настройки/язык вместе), `editor-diagnostics`, `generated-tasks`, `github-links`, `markdown`, `patch-apply`, `plural`, `project-files`, `project-templates`, `projects`, `skeleton-refresh`, `sse`, `usage`, `workspace-layout`, `workspace-mode` (21)
- `lib/core/__tests__/` — `formats`, `paths`, `pipeline` (3)
- `lib/core/agent/__tests__/` — `account-memory`, `action-guard`, `budget`, `design-guide`, `github-context`, `global-plan`, `history`, `loop-guard`, `patches`, `plan-generator`, `planner`, `project-rules`, `reminders`, `runner`, `step-requirements`, `step-state`, `suggestions`, `tool-args`, `tool-call-stream`, `tool-events`, `tool-runner`, `tutor-logic` (22)
- `lib/client/__tests__/agent-turn.test.ts` — чистые части хода агента: шаг плана, очередь патчей, текст ответа, подробности события
- `lib/core/auth/__tests__/` — `session-token`, `validation` (2)
- `lib/core/context/__tests__/` — `builder` (1)
- `lib/core/diff/__tests__/` — `diff` (парсер + аппликатор), `stream`, `view` (3)
- `lib/core/injection/__tests__/` — `detector` (1)
- `lib/core/llm/__tests__/` — `client` (1)
- `lib/core/masker/__tests__/` — `hash`, `masker` (2)
- `lib/core/parser/__tests__/` — `parser` (1)
- `lib/core/plan/__tests__/` — `progress`, `repository` (2)
- `lib/core/profiles/__tests__/` — `assignment`, `profiles` (2)
- `lib/core/skeleton/__tests__/` — `extractor` (1)
- `lib/core/validation/__tests__/` — `validator` (1)
- `lib/github/__tests__/` — `repo` (1)
- `lib/ide/__tests__/` — `engine-dom`, `engine-preview`, `folder-access`, `git-engine`, `graph`, `persistence`, `preview-cache`, `preview-entry`, `resolve`, `runtime`, `shell`, `zip-export` (12)
- `lib/ide/browser/__tests__/` — `bridge`, `plan`, `run`, `snapshot` (4)
- `lib/ide/index/__tests__/` — `symbols` (1)
- `lib/ide/tools/__tests__/` — `executor`, `search`, `terminal` (3)
- `lib/ide/workers/__tests__/` — `protocol` (1)
- `lib/server/__tests__/` — `chat-store`, `github-links`, `github-oauth`, `github-secret`, `github`, `hidden-tests`, `kv`, `password`, `rate-limit`, `task-quota`, `token-budget` (11)
- `lib/support/__tests__/` — `knowledge` (1)

## Генерируется и не коммитится

| Путь | Кто создаёт |
|---|---|
| `apps/web/public/wasm/`, `public/esbuild/`, `public/monaco/` | `apps/web/scripts/sync-wasm.js` (вызывается из `dev`/`build`/`postinstall`) |
| `apps/web/.runtime/esbuild-wasm/` | тот же `sync-wasm.js` (копия для серверного `hidden-tests.ts`) |
| `.next/`, `.turbo/`, `node_modules/`, `*.tsbuildinfo`, `next-env.d.ts` | сборка и установка зависимостей |
| `apps/desktop/src-tauri/target/`, `gen/schemas/`, `icons/` | `cargo` / Tauri CLI (`icons/` генерирует `cargo tauri icon`) |

## Как поддерживать карту

- **Добавил файл — дописал строку** в нужный раздел (и тест — в список `__tests__`).
- **Удалил файл** — удали строку, а если он был частью слоя, поправь `function.md` и `AGENTS.md`.
- **Перенёс файл** — путь в карте должен совпасть с `git ls-files`; карта не заменяет
  `AGENTS.md` (правила), `HARDCODE.md` (числа) и `function.md` (как всё связано между собой).
- Карта сверяется с деревом простой проверкой: `git ls-files` против строк этой таблицы — если
  файл есть в репозитории, но его нет здесь, карту пора обновить.

