# CodeSage — реестр хардкода и лимитов

> Живой список чисел, которые зашиты в коде. Новое число — сначала константа с именем,
> затем строка здесь. Если значение должно меняться без выкладки — оно читается из env
> (см. `.env.example` и `AGENTS.md`). Это не запрет на константы, а карта того, где их искать.

## Агент, квота и память

| Где | Значение | Как менять | Зачем |
|---|---|---|---|
| `apps/web/src/lib/core/agent/budget.ts` | Free 300k / Standard 2M / Pro 8M / Team 30M / «Тестировщик» 30M токенов в неделю; потолок безлимита `UNLIMITED_WEEKLY_TOKENS = 1 000 000 000`; TTL счётчика 8 дней; мягкий порог 80% | env `FREE_WEEKLY_TOKENS`, `STANDARD_WEEKLY_TOKENS`, `PRO_WEEKLY_TOKENS`, `TEAM_WEEKLY_TOKENS`, `TESTER_WEEKLY_TOKENS`, `UNLIMITED_WEEKLY_TOKENS` | недельная квота «новых» токенов; тариф `tester` открывается токеном из `CODESAGE_TESTER_TOKENS` |
| `apps/web/src/lib/billing/catalog.ts` | Standard 690 ₽, Pro 1990 ₽, Team 6990 ₽, Free 0 ₽; докупка +2M за 299 ₽ | константы каталога | тарифная сетка и пакет докупки |
| `apps/web/src/lib/billing/catalog.ts` | организации: «Преподаватель» 990 ₽/место (от 1), «ВУЗ» 490 ₽/место (от 30), «Компания» 790 ₽/место (от 5); скидка за объём 10/20/30/40% с 20/50/100/200 мест | `INSTITUTION_CATALOG`, `SEAT_DISCOUNTS` + `institutionQuote(kind, seats)` | витринные цены лицензий организаций: цена места убывает с числом мест, лицензия даёт право вести классы |
| `apps/web/src/components/app/PlanPanel.tsx` | `VOLUME_EXAMPLE_SEATS = 100` | константа модуля | пример сметы для скидки за объём в карточке организации |
| `apps/web/src/lib/core/diff/applier.ts` | `SEARCH_RECOMMENDED_LINES = 10` | промпт (отдельный коммит) | рекомендация размера SEARCH; жёсткого лимита строк нет |
| `apps/web/src/lib/server/chat-store.ts` | история 120 сообщений, TTL 7 дней, 5 фактов, 8 000 символов/сообщение, 500 символов/факт | константы модуля | память диалога в KV |
| `apps/web/src/lib/core/agent/history.ts` | compact trigger 40 сообщений, keep recent 12, stub 40 символов; ContextPolicy `window = 48`, `maxChars = 8 000`, `reasoning_content ≤ 12 000` | константы модуля | Auto Compact, обрезка окна и reasoning в истории |
| `apps/web/src/lib/core/agent/tool-args.ts` | `MIN_FILE_CONTENT_CHARS = 10`, `MAX_FILE_CHUNK_CHARS = 10 000` | константа модуля | заглушка отклоняется всегда; лимит 10 000 символов — только у `append_file` и `create_file` с `overwrite: true`; новый файл пишется одним `create_file` любого размера |
| `apps/web/src/lib/ide/file-page.ts` | `FILE_PAGE_CHARS = 6 000` (меньше `maxChars = 8 000` у ContextPolicy, чтобы подпись не срезалась) | константа модуля | страница `read_file`/`cat`: «показано M из N; остальное — read_file с offset: …»; тот же срез в промпте модели |
| `apps/web/src/lib/ide/file-outline.ts` | `OUTLINE_MAX_ENTRIES = 60`, `OUTLINE_MAX_CHARS = 2 000`, строка > 200 символов в оглавление не идёт | константы модуля | оглавление `read_file(outline: true)` и блоки `symbol` |
| `apps/web/src/lib/core/agent/project-rules.ts` | `MAX_RULE_FILE_CHARS = 6 000`, `MAX_RULES_TOTAL_CHARS = 12 000`; файлы `AGENTS.md`, `HARDCODE.md`, `.codesage/rules.md` (только корень воркспейса) | константы модуля | размер блока «ПРАВИЛА ПРОЕКТА» в динамическом контексте (третье system-сообщение) |
| `apps/web/src/lib/core/agent/loop-guard.ts` | suffix 80/100 символов, semantic 3 повтора (абзац ≥ 40), stagnation 4 хода / 0.85, проверка стрима каждые 50 символов, чтений файла ≤ 20, повтор одного фрагмента ≤ 2 (`MAX_REPEAT_READ_ROUNDS`), recovery ≤ 2 | константы модуля | детекторы петель и защита от бесконечных повторов |
| `apps/web/src/lib/core/llm/client.ts` | `DEFAULT_AGENT_MAX_TOKENS = 8 000` | env `AGENT_MAX_TOKENS` | лимит вывода одного раунда агента; `finish_reason: length` считается обрывом, а не валидным tool_call |
| `apps/web/src/lib/support/knowledge.ts` | `SUPPORT_MAX_MESSAGES = 6`, `SUPPORT_MAX_MESSAGE_CHARS = 2 000` | константы модуля | история и длина реплики чата поддержки; FAQ и системный промпт берут цифры из `catalog.ts`/`budget.ts` |
| `apps/web/src/app/api/support/chat/route.ts` | `SUPPORT_RATE_LIMIT` (20/мин), `SUPPORT_MAX_TOKENS` (800), `temperature: 0.2`, `thinking: disabled` | env `SUPPORT_RATE_LIMIT`, `SUPPORT_MAX_TOKENS` | бот поддержки: лимит и ответ модели; FAQ отвечает без токенов |
| `apps/web/src/lib/ide/browser/protocol.ts` | `MAX_PLAN_STEPS = 8`, `SNAPSHOT_MAX_CHARS = 1 400`, `STEP_MAX_CHARS = 160`, mobile 390×844 | константы модуля | экономика DOM-агента; узел-лимит снимка (`MAX_NODES = 400`) живёт в `preview-script.ts` рядом со скриптом iframe |
| `apps/web/src/app/api/agent/browser/route.ts` | `PLAN_MAX_TOKENS = 700`, `REPORT_MAX_TOKENS = 400`, `MAX_LOG_LINES = 12` | константы роута | лимиты двух вызовов DOM-агента |
| `apps/web/src/lib/core/agent/planner.ts` | шаги/ветки плана — структура, лимит раундов отсутствует | — | план как данные |
| `apps/web/src/lib/core/agent/plan-generator.ts` | `MAX_GENERATED_STEPS = 3`, `MAX_SUBSTEPS = 5` | константы модуля | общий план 1–3 этапа, внутри этапа 2–5 микро-шагов |
| `apps/web/src/lib/core/agent/runner.ts` | `MAX_GRAPH_CONTEXT_CHARS = 4 000` | константа модуля | граф в первом контексте |
| `apps/web/src/lib/core/agent/tool-runner.ts` | `MAX_RUN_COMMITS = 2` | константа модуля | не больше 2 коммитов за запуск; guard'ы батча инструментов (readPaths, preview/snapshot, лимит чтений) |
| `apps/web/src/lib/core/agent/action-guard.ts` | `MAX_REASONING_CHARS = 6 000`, `MAX_REASONING_LINES = 120`, `MAX_ACTION_RETRIES = 1`, `MAX_TRUNCATION_RETRIES = 1`, `MAX_STREAM_INTERRUPTS = 1` | константы модуля | обрыв «философии» без tool_call; один повтор «сейчас же вызови инструмент»; один повтор после обрыва вывода; один повтор после обрыва SSE (`stream_interrupted`) — второй обрыв уже не закрывает шаг |
| `apps/web/src/lib/core/agent/step-requirements.ts` | `REQUIRED_STEP_TOOLS` (10 инструментов; без `github_set_secret` и `browser_snapshot`), `EXTERNAL_ACTION_TOOLS`, `FILE_MUTATION_TOOLS`, `PRODUCTIVE_STEP_TOOLS` | списки модуля | шаг плана закрывается только по отработавшим инструментам, названным в нём |
| `apps/web/src/lib/client/editor-state.ts` | нет лимитов; активный файл в памяти вкладки | — | снимок для наставника |

## Rate limit (env + дефолт в минуту)

| Роут | Env | Дефолт |
|---|---|---|
| `/api/agent/chat` | `AGENT_CHAT_RATE_LIMIT` | 20 (не считается для `tester` и `unlimited`: один прогон агента — десятки POST-раундов) |
| `/api/agent/history` | `AGENT_HISTORY_RATE_LIMIT` | 60 |
| `/api/agent/plan` | `AGENT_PLAN_RATE_LIMIT` | 10 |
| `/api/agent/browser` | `BROWSER_AGENT_RATE_LIMIT` | 12 |
| `/api/mentor/chat` | `MENTOR_CHAT_RATE_LIMIT` | 30 |
| `/api/lessons/generate` | `LESSONS_RATE_LIMIT` | 10 |
| `/api/support/chat` | `SUPPORT_RATE_LIMIT` | 20 |
| `/api/auth/{login,register,me}` | `AUTH_RATE_LIMIT` | 10 |
| `/api/classes/**`, `/api/assignments/**` | `CLASSES_RATE_LIMIT` | 30 |
| `/api/progress` | `PROGRESS_RATE_LIMIT` | 60 |
| `/api/billing/activate` | `BILLING_ACTIVATE_RATE_LIMIT` | 10 |
| `/api/github/{connection,push,pull,repos,pages,runs,artifact,secrets,links}` | `GITHUB_RATE_LIMIT` | 20 |

Все окна — `60_000` мс; `MAX_KEYS = 5_000` в `apps/web/src/lib/server/rate-limit.ts`.

## Песочница, VFS и предпросмотр

| Где | Значение | Заметка |
|---|---|---|
| `apps/web/src/lib/ide/folder-access.ts` | `MAX_FOLDER_FILES = 600`, `MAX_FOLDER_FILE_CHARS = 400_000` | импорт папки с диска |
| `apps/web/src/lib/ide/persistence.ts` | `MAX_SNAPSHOT_CHARS = 1_500_000`, `MAX_FILE_CHARS = 400_000`; файлы проекта — `codesage:project:<id>` | снимок в localStorage |
| `apps/web/src/hooks/use-ide-engine.ts` | `AUTO_PERSIST_DELAY_MS = 700` | дебаунс автосохранения файлов проекта |
| `apps/web/src/lib/client/chat-storage.ts` | `MAX_STORED_CHAT_ITEMS = 100` | локальная история чата |
| `apps/web/src/lib/ide/tools/search.ts` | 8 файлов, 4 строки/файл, 2 000 символов ответа; `SEARCH_CONTEXT_LINES = 3` — строк вокруг совпадения для `context` | `search_code` |
| `apps/web/src/lib/ide/index/symbols.ts` | `SYMBOL_FILES_LIMIT = 400`, `SYMBOL_RESULT_LIMIT = 20`, `SYMBOL_MAX_CHARS = 2_000` | индекс символов |
| `apps/web/src/lib/ide/graph.ts` | `GRAPH_MAX_FILES = 80`, `GRAPH_MAX_EDGES = 240` | граф импортов/вызовов |
| `apps/web/src/lib/client/project-files.ts` | 600 файлов, 160 КБ/файл, 4 МБ всего | импорт проекта (тесты и `.d.ts` тоже остаются в песочнице) |
| `apps/web/src/lib/core/paths.ts` | `IGNORED_SEGMENTS`: node_modules, .git, .next, .turbo, .vercel, .runtime, dist, build, out, coverage, target, vendor; сгенерированные ассеты — `public/monaco|wasm|esbuild` (`GENERATED_ASSET_SEGMENTS`) | что не читается, не анализируется и не пишется; тесты/.d.ts/.min.* отсекает только `isAnalysisExcludedPath` |
| `apps/web/src/lib/client/commands.ts` | 400 файлов и 40 команд в палитре | `Cmd/Ctrl+K` |
| `apps/web/src/lib/client/workspace-layout.ts` | левая панель 224–420 px, правая 320–640 px, дефолт 288/400 | раскладка |
| `apps/web/src/lib/client/project-templates.ts` | имя проекта ≤ 60 символов | шаблоны |
| `apps/web/src/lib/ide/runtime.ts` | Pyodide 0.26.4 (CDN), `http://`/CDN ассеты не инлайнятся | Python-предпросмотр |
| `apps/web/src/lib/ide/preview-cache.ts` | `PREVIEW_CACHE_LIMIT = 6` готовых страниц предпросмотра в памяти вкладки (LRU) | пересборка без правок не запускает esbuild заново |
| `apps/web/src/lib/ide/preview-cdn.ts` | `PREVIEW_CDN = "https://esm.sh"`, `PREVIEW_REACT_VERSION = "18.3.1"` | закреплённая версия React: без редиректа браузер кэширует модули сам |
| `apps/web/src/lib/github/repo.ts` | `MAX_PUSH_FILES = 400`, `MAX_PUSH_BYTES = 1_500_000`, `MAX_PUSH_PATH_CHARS = 240`, `MAX_REPO_NAME_CHARS = 100`, `MAX_REPO_DESCRIPTION_CHARS = 350`, PAT 20–255 символов | GitHub push/pull: лимиты на снимок, имя и описание репозитория |
| `apps/web/src/lib/server/github.ts` | `BLOB_CHUNK = 8` файлов на пачку запросов, `MAX_MESSAGE_CHARS = 500`, `MAX_RUNS = 5` запусков Actions | Git Data API: blob → tree → commit → ref; сборки и артефакты |
| `apps/web/src/lib/server/github-oauth.ts` | `GITHUB_OAUTH_SCOPES = "repo workflow"`, `GITHUB_OAUTH_STATE_TTL_SEC = 300`, длина `state` — 32 hex | Вход кнопкой через GitHub OAuth App |
| `apps/web/src/lib/server/github-secret.ts` | `SECRET_NAME_MAX = 100`, `SECRET_VALUE_MAX_BYTES = 16 * 1024`, имя по `SECRET_NAME_PATTERN = /^[A-Z_][A-Z0-9_]*$/`, префикс `GITHUB_` зарезервирован | секреты GitHub Actions: длину 48 КБ GitHub считает своей, наши токены и ключи столько не весят |
| `apps/web/src/lib/server/github-links.ts` | `MAX_LINKS = 20` привязок на пользователя, `MAX_SESSION_CHARS = 120`, ветка по умолчанию `main` | таблица `github_links`: проект (`sessionId`) → `owner/repo` + ветка |

## Редактор и UI

| Где | Значение | Заметка |
|---|---|---|
| `apps/web/src/lib/client/editor-settings.ts` | шрифт 10–24 px (дефолт 13), таб 2–8 (дефолт 2) | `editor-settings` в localStorage |
| `apps/web/src/lib/client/editor-tabs.ts` | `MAX_OPEN_TABS = 12` | вкладки редактора |
| `apps/web/src/components/workspace/EditorPane.tsx` | `PERSIST_DELAY_MS = 800` | дебаунс снимка |
| `apps/web/src/components/workspace/PreviewPane.tsx` | mobile 390×844 (из `protocol.ts`), полноэкранный режим — портал `fixed inset-0 h-dvh` | предпросмотр |
| `apps/web/src/components/project/ProjectSessionView.tsx` | дебаунс обновления скелета 1 500 мс | панель скелета, не cachePrefix |
| `apps/web/src/components/classes/ClassesPanel.tsx`, `ClassDetail.tsx` | `COPY_FEEDBACK_MS = 1500` | подпись «Скопирован» у кода приглашения |
| `packages/content/src/tasks/index.ts` | `TASK_XP`: critical 40, major 30, minor 20 | XP за решённую задачу практики; ключ прогресса `task:<id>` (сгенерированной задаче severity даёт `generatedTaskToTask`) |
| `apps/web/src/lib/client/generated-tasks.ts` | `MAX_GENERATED_TASKS = 8` | сколько сгенерированных задач держит localStorage (`codesage:generated-tasks:v1`) |
| `apps/web/src/lib/classes/assignment-logic.ts` | 20 файлов, 40 000 символов/файл, 200 000 всего, 10 тестов, 4 000 символов/тест | задания класса |
| `apps/web/src/lib/classes/test-results.ts` | 40 запросов, 120 событий, 4 000 текста, 800 сообщение | отчёт сдачи |
| `apps/web/src/lib/server/hidden-tests.ts` | 1 000 мс тест, 1 500 мс модуль, 6 000 мс сдача, 200 экспортов | `node:vm` |
| `apps/web/src/lib/server/progress.ts` | 500 ключей, XP ≤ 10 000 000, стрик ≤ 3 650 | `learning_progress` |
| `apps/web/src/lib/server/kv.ts` | `MAX_MEMORY_KEYS = 500` | память без Redis |
| `apps/web/src/lib/server/password.ts` | scrypt keylen 64, salt 16 байт | пароли |
| `apps/web/src/lib/server/session.ts` | TTL сессии (`SESSION_TTL_SEC`) | 30 дней — в константе модуля |

## Бизнес-цифры и тексты

| Где | Значение | Заметка |
|---|---|---|
| `apps/web/src/landing/pages/classic/pricing.tsx` | тарифы и цены берутся из `PLAN_CATALOG` | лендинг и FAQ |
| `apps/web/src/landing/content.ts` | тарифы и цены берутся из `PLAN_CATALOG`, контент обоих лендингов | дополнительный лендинг `/landing` |
| `apps/web/src/lib/billing/pricing.ts` | наценка/курс юаня и окна peak/off-peak | юнит-экономика |
| `apps/web/src/lib/billing/plan.ts` | `student_pro` / `student_edu` → Standard; `pro` → Pro; `generator` / `student_generator` / `pro_plus` → Team | лицензии |
| `apps/web/src/lib/billing/key-code.ts` | личный ключ ученика `CODESAGE-` + 2 группы по 4, ключ лицензии `CODESAGE-LIC-` + 3 группы по 4; алфавит 32 символа без `0/O/1/I` | коды активации |
| `apps/web/src/lib/billing/institution.ts` | `FREE_LICENSE_SEATS = 1000`, `FREE_LICENSE_MONTHS = 120`, `FREE_LICENSE_PLAN = "pro"` | «Тестировщик»/безлимит получают лицензию без покупки (`ensureOwnedLicense`); ученикам приходит Pro, а не `tester` |
| `apps/web/scripts/licenses-issue.ts` | срок лицензии по умолчанию 12 мес. (1–60), тариф мест по умолчанию `pro` | ключ лицензии |
| `apps/web/src/lib/classes/logic.ts` | `KEY_LABEL_MAX = 80`, минимум 2 символа у имени в ключе | подпись личного ключа |
| `apps/web/src/lib/server/task-quota.ts` | Free 3 задачи/день (исторический fallback; Pro/Team безлимитны) | `DEFAULT_FREE_DAILY_TASKS` |
| `apps/web/src/lib/core/agent/memory.ts` | `max_tokens: 80`, `temperature: 0.1` у сжатия истории | серверный вызов |

## Как искать новые числа

```powershell
Get-ChildItem apps/web/src, packages/content/src -Recurse -File |
  Where-Object { $_.Extension -in '.ts','.tsx' } |
  Select-String -Pattern 'const [A-Z_]+ = [0-9_]+|MAX_|LIMIT|300_000|690|1990|6990|299'
```
