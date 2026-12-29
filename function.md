# CodeSage — функционал и логика кода

> Что делает продукт, из каких частей состоит и как они связаны. Документ для нас и для
> новых разработчиков: здесь функционал и схемы, а правила работы, гейты, переменные окружения
> и «грабли» — в [`AGENTS.md`](./AGENTS.md), карта всех файлов репозитория — в
> [`FILES.md`](./FILES.md). Что осталось сделать — в [`Plan.md`](./Plan.md) и
> [`next.md`](./next.md), история — в [`story.md`](./story.md).
>
> **Сокращения путей:** `src/...` — это `apps/web/src/...`, `content/...` — это
> `packages/content/src/...`. Остальные пути — от корня репозитория.

## 1. Продукт в одном экране

CodeSage — браузерный мультитул: **агент-разработчик + сократический наставник + песочница с
редактором** в одном воркспейсе, плюс генератор личных задач, классы для преподавателя и бот
поддержки.

```
┌──────────────────────────── ПОЛЬЗОВАТЕЛЬ ─────────────────────────────┐
│  гость (квота по IP)            аккаунт (users.plan: free/standard/   │
│                                  pro/team/tester/unlimited)           │
└───────────────┬──────────────────────────────────────────────────────┘
                │
   ┌────────────┴───────────┬──────────────────┬─────────────────────┐
   │  Воркспейс /project    │  Практика /tasks │  Классы /classes    │
   │  агент + наставник     │  генератор задач │  преподаватель и    │
   │  песочница и git       │  XP и стрик      │  студент, сдачи     │
   └────────────┬───────────┴────────┬─────────┴──────────┬──────────┘
                │                    │                    │
      браузер: memfs, esbuild-wasm, Monaco, git, DOM-мост  │
                │  HTTP/SSE            │  HTTP              │  HTTP
   ┌────────────┴────────────────────┴────────────────────┴──────────┐
   │  сервер (Next.js route handlers): LLM-прокси, квота и лимиты,   │
   │  KV-память, Postgres (аккаунты, классы, задания, прогресс)      │
   └─────────────────────────────────────────────────────────────────┘
```

Три идеи, на которых держится продукт:

1. **Код остаётся у пользователя.** Файлы проекта живут в `memfs` вкладки, сборка и предпросмотр —
   на клиенте (`esbuild-wasm`), на сервер уходит только код для анализа и сжатая память диалога.
   Секреты маскируются на устройстве до отправки в модель (маскер L1).
2. **Контуры — это данные.** Два профиля (`dev_solo` и `learn_with_teacher`) задают список
   инструментов, текст инструкции и права на файлы. Сервер сам фильтрует инструменты, клиент
   только просит контур.
3. **Деньги стережёт недельная квота токенов, а не число шагов.** Раундов агента не ограничиваем;
   считаем «новые» токены (промахи кэша + ответ) в KV через `INCRBY`, ключ на ISO-неделю.
   Инвариант кэш-префикса — первый system-месседж не меняется никогда.


## 2. Монорепо: где что лежит

```
package.json / turbo.json / pnpm-workspace.yaml   оркестрация: pnpm dev|build|lint|test|check-types → turbo
apps/web/                                        приложение Next.js (@codesage/web)
  package.json                                   все зависимости и app-скрипты
  next.config.ts, tsconfig.json, eslint.config.mjs, vitest.config.mts, drizzle.config.ts
  scripts/                                       sync-wasm.js, patch-almostnode.js, generate-keys.ts, check-licenses.mjs
  public/                                        статика; wasm/, esbuild/, monaco/ генерируются и не коммитятся
  src/app/                                       App Router: (app), (auth), api + реэкспорты страниц лендинга
  src/components/                                UI: workspace, project, chat, app, classes, ui
  src/hooks/                                     use-agent-chat, use-mentor-chat, use-ide-engine, use-plan, ...
  src/lib/core/                                  агент, контуры, контекст, план, диффы, маскер, парсер, LLM
  src/lib/ide/                                   memfs, компилятор, инструменты, граф, git, предпросмотр, DOM-мост
  src/lib/server/                                KV, квота, rate limit, сессии, пароли, классы, задания, скрытые тесты
  src/lib/client/                                состояние UI: редактор, патчи, чат, прогресс, тема, проекты
  src/lib/billing, src/lib/classes,              тарифы и лицензии (в т.ч. организаций), логика заданий и отчётов,
  src/lib/support, src/lib/sandbox               база знаний поддержки, браузерный раннер тестов
  src/landing/                                   лендинг: pages/classic|v2, components/classic|v2|chrome,
                                                 content.ts, style-switch.ts (в app/ — однострочные реэкспорты)
  src/db/                                        схема Drizzle + ленивый клиент (neon-http)
apps/desktop/                                    каркас десктопной оболочки (Tauri 2, не собирался)
.github/workflows/ci.yml, .codesage/rules.md     гейт в CI и правила проекта для агента
packages/content/                                пакет @codesage/content
  src/curriculum/{types,units,index}.ts          маршрут «Отладка JavaScript в чужом проекте»: юниты × шаги
  src/tasks/{types,index}.ts                     справочники задач (категории, важность, TASK_XP) и типы
  src/tutor/hints.ts                             уровни подсказок 1–5, FREE_ATTEMPTS
```

- Контент импортируется как `@codesage/content/curriculum`, `@codesage/content/tasks`,
  `@codesage/content/tasks/types`, `@codesage/content/tutor/hints`.
- Алиасы продублированы в трёх местах и обязаны совпадать: `apps/web/tsconfig.json` (`paths`),
  `apps/web/vitest.config.mts` (`resolve.alias`), `apps/web/next.config.ts` (`transpilePackages`).
- Статического каталога задач и страницы «Маршрут» (`/app`) больше нет: `/app` редиректит на
  `/home`, задачи приходят из генератора, маршрут остался контентом для плана наставника.

## 3. Общая архитектура: кто что считает

| Слой | Где | Что делает |
|---|---|---|
| Песочница | браузер, `src/lib/ide/*` | VFS (`memfs`), сборка (`esbuild-wasm` в воркере), предпросмотр в `iframe`, git (`isomorphic-git`), снимок в `localStorage` |
| Агент (клиент) | `src/lib/core/agent/*`, `src/hooks/use-agent-chat.ts` | цикл раундов, исполнение инструментов, патчи, план, подтверждения, стрим |
| Агент (сервер) | `src/app/api/agent/*`, `src/lib/core/llm/client.ts` | сборка контекста и кэш-префикса, вызов DeepSeek, фильтр инструментов, квота, rate limit, память в KV |
| Наставник | `src/app/api/mentor/chat`, `src/lib/core/agent/tutor-logic.ts` | сократический диалог, уровень подсказки по попыткам, план сессии в KV |
| Аккаунты и БД | `src/lib/server/*`, `src/db/*` | сессии, классы, задания, сдачи, прогресс, лицензии |
| Контент | `packages/content` | маршрут, справочники задач, тексты уровней подсказок |

Правило границы: всё, что можно проверить без `fetch`/VFS/React, живёт в чистых модулях
(`src/lib/core/**`, `src/lib/classes/*-logic.ts`, `src/lib/ide/browser/{plan,run,snapshot}.ts`) и
покрыто Vitest; тонкие обёртки (роуты, компоненты) только связывают чистое ядро с I/O.

## 4. Контуры и доступ

| Контур | UI-метка | Кто | Инструменты | Правки |
|---|---|---|---|---|
| `dev_solo` | Разработка | разработчик | `read_file`, `create_file`, `append_file`, `delete_file`, `run_terminal_command`, `start_preview`, `browser_snapshot`, `git_init`, `git_commit`, `git_status`, `git_log`, `search_code`, `find_symbol`, `get_dependency_graph`, `get_call_graph`, `get_impact_analysis` | `fileAccess: 'edit'`, живое применение патчей, автономный режим доступен |
| `learn_with_teacher` | Наставник | студент | `read_file`, `start_preview`, `browser_snapshot`, `git_status`, `git_log`, `search_code`, `find_symbol`, графовые tools | `fileAccess: 'suggest'`: только патчи с объяснением, без `create_file`, терминала и коммитов |

```
клиент: contour = 'dev_solo' | 'learn_with_teacher'   (WorkspaceMenuBar, localStorage codesage:agent-contour)
   │ POST /api/agent/chat { contour, ... }
   ▼
сервер: isContourId(contour) → getProfile(contour) → filterTools(TOOLS, profile)
        buildSystemInstruction(profile, { autonomous })  — второй system-месседж
        enforceSystemMessages(...)                        — клиентские system-сообщения заменяются
        injectProjectRules(...)                           — AGENTS.md/HARDCODE.md/.codesage/rules.md
                                                            третьим system-сообщением, cachePrefix не тронут
        isAgentAvailable(...) → иначе 403 tutor_only
```

- **Правила проекта** (`src/lib/core/agent/project-rules.ts`): клиент читает из песочницы
  `AGENTS.md`, `HARDCODE.md` и `.codesage/rules.md` (`src/lib/client/project-rules.ts`) и отдаёт их
  в теле запроса, сервер отбирает только корень воркспейса и режет по лимитам
  (`MAX_RULE_FILE_CHARS = 6 000`, `MAX_RULES_TOTAL_CHARS = 12 000`). Блок живёт в динамической
  части контекста, рядом с фактами памяти аккаунта.

- Профили — данные в `src/lib/core/profiles/registry.ts`; короткая метка `label` в промпт не входит
  и кэш-префикс не меняет.
- **Tutor-only** (`src/lib/core/profiles/access.ts`): `learn_with_teacher` и любой `assignmentId`
  (режим задания) не имеют вкладки «Агент»; `/api/agent/chat` и `/api/agent/plan` отвечают
  `403 tutor_only`.
- **Режим задания** (`withAssignmentPolicy` в `src/lib/core/profiles/assignment.ts`): терминал и
  коммиты выключены, `create_file` только при `allowCreateFiles`, патчи вне файлов задания
  отбрасываются, квота не списывается (rate limit и проверка членства остаются). Включается
  только через `assignmentId`, который сервер достаёт из БД.
- **Автономный режим** (`resolveAutonomous`): только явное `true`, только у контура с
  `autonomousRules` (`dev_solo`) и никогда в режиме задания.

## 5. Агент-разработчик

### 5.1 Один запуск (`runAgent`, `src/lib/core/agent/runner.ts`)

```
runAgent({ task, files, profile, settings, planSteps, onTool, onPatch, onChunk, signal })
  │
  ├─ контекст: скелет + policy + граф зависимостей (≤ 4 000 символов) + локальный план
  ├─ autoCheckpoint: коммит грязного состояния перед правками
  │
  ┌─► раунд (без лимита числа раундов; деньги = недельная квота)
  │     POST /api/agent/chat  stream: true   → SSE
  │     события: reasoning, message, tool_calls, usage, budget, compacted,
  │               reasoning_limit, truncated, loop_detected, stagnation, done, error
  │     текстовый ответ + старые патчи → PatchStreamTracker → VFS сразу после REPLACE (+ onPatch)
  │
  ├─ tool_calls: батч через tool-runner → StepState (мутации, коммиты ≤ 2, лимиты чтений)
  │     read-only инструменты — всегда; изменяющие — по настройкам (ToolApprovalList)
  │     результат → сообщение модели → следующий раунд
  │
  └─ финал: пустой ответ без инструментов/патчей закрывает шаг только если шаг продуктивный
            (action-guard: один повтор «сейчас же вызови инструмент», затем incompleteStep)
```

### 5.2 Инструменты и их права

| Инструмент | Что делает | Где |
|---|---|---|
| `read_file`, `create_file`, `append_file`, `delete_file` | файлы VFS; `create_file`/`delete_file` без `path` отклоняются, `append_file` только в `dev_solo`/задании с `allowCreateFiles` | `src/lib/ide/tools/fs.ts`, `executor.ts` |
| `search_code` | текст по VFS: 8 файлов, 4 строки/файл, 2 000 символов | `src/lib/ide/tools/search.ts` |
| `find_symbol` | индекс tree-sitter по содержимому: `файл:строка — вид имя` | `src/lib/ide/index/symbols.ts` |
| `get_dependency_graph`, `get_call_graph`, `get_impact_analysis` | детерминированный граф импортов/вызовов и impact-анализ, без LLM | `src/lib/ide/graph.ts`, `src/lib/ide/tools/graph.ts` |
| `start_preview`, `browser_snapshot` | сборка предпросмотра и снимок DOM (в снимке — `viewport: W×H`) | `src/lib/ide/tools/browser.ts` |
| `run_terminal_command` | shell по VFS (`ls`, `cat`, `mkdir`, `rm`, ...) | `src/lib/ide/tools/terminal.ts` |
| `git_init`, `git_commit`, `git_status`, `git_log` | настоящий git в песочнице (isomorphic-git) | `src/lib/ide/tools/git.ts` |

### 5.3 Защиты от «мусора» и зацикливания

| Модуль | Что проверяет |
|---|---|
| `tool-args.ts` | только полный JSON-объект; `placeholder`/контент < 10 символов; ≤ 10 000 символов (`MAX_FILE_CHUNK_CHARS`) — только `append_file` и `create_file` с `overwrite: true`, новый файл пишется целиком одним вызовом |
| `file-page.ts` | страница файла для `read_file` и `cat` (`FILE_PAGE_CHARS = 6 000`): «показано M из N; остальное — read_file с offset: …» — молчаливого среза в истории больше нет |
| `tool-call-stream.ts` | дельты копятся без парсинга, `finalize()` после `finish_reason`: `tool_calls` — единственный валидный финал с вызовами, `length` → `truncated`, `stop` с недособранными — `incomplete` |
| `tool-runner.ts` | guard'ы батча: `readPaths` (не читать файл дважды за запуск; страницы различаются ключом `путь#offset`), `catPaths` (повторный `cat` даёт подсказку `read_file` с offset), preview/snapshot без правок, ≤ 2 коммита, file read ceiling; повтор фрагмента (`MAX_REPEAT_READ_ROUNDS`), потолок чтений и повтор `cat` — `loopBlocked` (растёт счётчик recovery) |
| `action-guard.ts` | лимит reasoning (`MAX_REASONING_CHARS/LINES`), один повтор действия (`MAX_ACTION_RETRIES`), один повтор после обрыва (`MAX_TRUNCATION_RETRIES`) |
| `loop-guard.ts` | thinking/semantic/output петли по стриму (`loop_detected`), stagnation по Jaccard, tool-call loop по отпечатку «имя+args», recovery вместо «стоп навсегда» (`MAX_LOOP_RECOVERIES`); `loop_detected` с `tool_calls` разбирается так же — вызовы зацикленного раунда не исполняются |
| `step-state.ts` | флаги шага (`hasAction`, `hasProductiveAction`, `lastToolFailed`), счётчики мутаций, коммитов, петель и повторов чтения (`observeReasoning`, `recordToolSignature`, `recordLoopRecovery`, `recordRepeatRead`); продуктивное действие сбрасывает счётчики петель — один класс вместо россыпи `let` |
| `reminders.ts` | формулировки напоминаний и контекст шага плана |

### 5.4 Патчи `SEARCH/REPLACE` и живое применение

Формат Cline: блок с путём файла в заголовке, `<<<<<<< SEARCH` / `=======` / `>>>>>>> REPLACE`.
Совпадение — точное или нестрогое по отступам; жёсткого лимита строк нет (рекомендация 1–10 в промпте).

```
SSE message-дельты ──► PatchStreamTracker (src/lib/core/diff/stream.ts)
                          │  блок закрыт строкой >>>>>>> REPLACE
                          ▼
                     applyOnePatch (src/lib/core/agent/patches.ts) ──► VFS.writeFile
                          │                                              │
                          └─► onPatch ─► useAgentChat ─► ide.syncEngine() (редактор и дерево файлов)
```

- В режиме `patchMode: 'apply'` правка попадает в редактор сразу по потоку; в конце запуска патчи
  повторно не применяются (иначе двойная запись).
- В `propose`-режиме (и в учебном контуре) патчи ждут кнопок «Применить / Отклонить».
- Перед агентом и ручной правкой ставится чекпоинт (`autoCheckpoint`) — откат возвращает файл.
- `create_file` с текстом патча отклоняется guard'ом: патч должен идти патчем.

### 5.5 Два плана: локальный и общий

| План | Что это | Где живёт | Кто пишет |
|---|---|---|---|
| Локальный (`RealtimePlan`) | шаги текущего запроса, статусы, время, fix-ветки | `codesage:work-plans:v1` в localStorage, собирает `buildWorkPlan` (`planner.ts`) | клиент на каждом шаге |
| Общий (`PlanDocument`) | цель и 1–3 этапа с микро-планом `substeps` (≤ 5) | KV `agent-plan:{sessionId}` (TTL 7 дней), `ensure/advance/reset` через `/api/agent/plan` | `plan-generator.ts` один раз (`ensure`), `advance`/`reset` модель не зовут |

- `PlanCanvas` рисует оба: основной маршрут — общий план из KV, локальный — запасной путь или
  свёрнутый `<details>`; fix-ветки раскрываются под упавшим шагом и возвращают родителя в работу
  после успешного исправления.
- На сервер уходит только `planDigest` — отпечаток `nodes` без цели и веток (`codesage:plan-digest:*`),
  поэтому обновление плана не тратит токены и не инвалидирует кэш-префикс.

### 5.6 Автономный режим

`autonomous` — флаг в `agent-settings` (localStorage), переключатель в `/settings` и шапке
`AgentPanel`. Включается только у `dev_solo`. `runAgent` получает `planSteps` и в одном запуске
проходит все оставшиеся этапы общего плана (батч `tool_calls`, без лимита раундов), возвращает
`completedPlanSteps`; `useAgentChat` закрывает их в KV. Шаг не закрывается текстом без инструментов
и патчей: сначала один повтор требования действия, затем `incompleteStep` — план не двигается.
В автономном режиме карточки правок и подтверждения не рисуются, вместо них строка
«Применено N файлов».

### 5.7 Память и ключи KV

| Ключ | TTL | Что содержит | Где код |
|---|---|---|---|
| `codesage:chat:{sessionId}` | 7 дней | история диалога (≤ 120 сообщений, 8 000 символов/сообщение) | `src/lib/server/chat-store.ts` |
| `codesage:memory:{sessionId}` | 7 дней | сжатые факты (≤ 5, 500 символов/факт) | там же |
| `codesage:plan-digest:{sessionId}` | — | отпечаток шагов плана для промпта | там же |
| `codesage:account-memory:{userId}` | — | долгая память аккаунта (префикс `[ПАМЯТЬ АККАУНТА]`) | `account-memory.ts` |
| `plan:{sessionId}` | 7 дней | учебный план сессии наставника | `src/lib/core/plan/repository.ts` + `plan-store.ts` |
| `agent-plan:{sessionId}` | 7 дней | общий план агента (цель + этапы + substeps) | там же (`AGENT_PLAN_KEY_PREFIX`) |
| `codesage:budget:week:{user:<id>\|ip:<адрес>}:{ISO-неделя}` | 8 дней | недельная квота, `INCRBY` | `src/lib/server/token-budget.ts` |
| `codesage:ratelimit:{key}:{bucket}` | 2 мин | общий rate limit (`INCRBY` по окну) | `src/lib/server/rate-limit.ts` |
| `codesage:task-quota:{plan}:{день}:user:{id}` | — | исторический дневной лимит задач (fallback) | `src/lib/server/task-quota.ts` |

Без Redis (dev, тесты) те же функции работают на `Map` инстанса — интерфейс и ответы совпадают.
`reasoning_content` assistant-сообщений сохраняется в истории и возвращается в следующий раунд;
если старые сообщения без него — на раунд выключается `thinking` (`needsThinkingFallback`).

### 5.8 Контекст и кэш-префикс

```
system[0]: cachePrefix = buildCachePrefix(скелет проекта, policy.md)   ← не меняется никогда
system[1]: buildSystemInstruction(profile, { autonomous })             ← зависит только от контура/флага
...
история: Auto Compact (40 сообщений → оставить 12) → ContextPolicy (window 48, maxChars 8 000)
пользовательские запросы: скелет, диффы, ошибки сборки, граф (≤ 4 000 символов), локальный план
```

- Маскер L1 (`src/lib/core/masker/*`) вырезает секреты на устройстве до отправки; переопределения —
  только с подписью, аудит без запросов к LLM.
- `cacheComponents: true` в Next: в статическом prerender нельзя `cookies()` / `new Date()` /
  `Math.random()` — динамика уходит в `<Suspense>`, клиентский компонент или `'use cache'`.

## 6. DOM-агент (проверка результата)

Модель вызывается **дважды** на сценарий (`POST /api/agent/browser`), шаги исполняет клиент:

```
1) mode: plan    вход: задача + снимок DOM (≤ 1 400 символов, ≤ 400 узлов)
   выход: JSON { steps: [...] } ≤ 8 шагов: click | type | wait | assert | read | open
2) runBrowserPlan (клиент, src/lib/ide/browser/run.ts) — ноль токенов на шаг
   postMessage-мост в iframe: preview-script.ts (внутри sandbox) ↔ bridge.ts (родитель)
3) mode: report  вход: задача + план + журнал шагов (≤ 160 символов/строка, ≤ 12 строк)
   выход: 2–4 предложения отчёта
```

- `browser_snapshot(device)` — единственный инструмент самой модели в чате; `device: 'mobile'`
  выставляет iframe 390×844 и строку `viewport: W×H` в начале снимка.
- `open` разрешён только как `#id` в том же документе (`checkOpenTarget` и в клиенте, и в скрипте).
- Лимиты — `src/lib/ide/browser/protocol.ts` (`MAX_PLAN_STEPS`, `SNAPSHOT_MAX_CHARS`, `STEP_MAX_CHARS`);
  панель предпросмотра запускает сценарий кнопкой «Прогнать» (`use-browser-agent.ts`).

## 7. Воркспейс `/project`: песочница, редактор, git

```
/project (ProjectSessionView)
  ├─ useIdeEngine ─ VirtualFileSystem (memfs) ─ компилятор (esbuild-wasm в web worker)
  │                   │             │                  └─ BuildResult { js, css } → createPreviewHtml → iframe
  │                   │             └─ GitEngine (isomorphic-git): ensureCheckpoint / commit / branches / restore
  │                   └─ persistence: files → localStorage codesage:project:<sessionId> (debounce 700 мс)
  ├─ полный режим (WorkspaceLayout): файлы и план │ редактор + терминал │ чат и изменения
  └─ минималистичный (MinimalWorkspace): поле задачи + панели «Редактор / Терминал / Браузер / Изменения»
```

- **Форматы — один реестр** `src/lib/core/formats.ts`: `WORKSPACE_FORMATS` → `CODE_EXTENSIONS` (анализ),
  `WORKSPACE_EXTENSIONS` (VFS), `PROJECT_IMPORT_EXTENSIONS` (импорт). JS/TS/JSX/TSX, Python, Rust, Go,
  C, C++, C#, JSON/CSS/HTML/MD/конфиги; `.env` не импортируется; HTML/CSS/SCSS и нативные языки имеют
  `loader: null` (esbuild их не собирает).
- **Отбор путей — два уровня** (`src/lib/core/paths.ts`): `isIgnoredPath` — зависимости, сборки,
  тулчейны (`node_modules`, `.git`, `.next`, `.turbo`, `.vercel`, `.runtime`, `dist`, `build`, `out`,
  `coverage`, `target`, `vendor`) и сгенерированные ассеты `public/monaco|wasm|esbuild`; их нет ни в
  песочнице, ни в анализе, ни в снимке. `isAnalysisExcludedPath` добавляет тесты, `.d.ts` и `.min.*` —
  они остаются в VFS (проект виден целиком), но в скелет не идут, иначе литералы инъекций в тестах
  блокируют проект.
- **Предпросмотр** — `detectPreviewEntry` (`src/lib/ide/preview-entry.ts`): JS/TS → esbuild;
  HTML → инлайн локальных CSS/JS; CSS-only → образец страницы; Python → Pyodide из CDN (лениво);
  Rust/Go/C/C++/C# → честная ошибка «внешний тулчейн»; SCSS/SASS/LESS/MD пока не компилируются.
  CSS вставляется отдельным `<style>`, `</style>`/`</script>` экранируются.
- **Git и чекпоинты**: `GitEngine.ensureCheckpoint` коммитит грязное состояние (или HEAD),
  `GitEngine.restore` возвращает файлы коммита и удаляет добавленные после (HEAD не двигается);
  ветки — `branches/createBranch/checkoutBranch`, переключение только на чистом дереве.
- **GitHub (публикация)** — серверный мост `src/lib/server/github.ts` + панель `GithubPanel` на
  вкладке «Изменения». Токен вводится один раз (OAuth-кнопка «Войти через GitHub», если заданы
  `GITHUB_OAUTH_CLIENT_ID/SECRET`, — `src/lib/server/github-oauth.ts`, `/api/github/oauth/[start|callback]`,
  `state` в HttpOnly-cookie; иначе PAT), проверяется `GET /user` и остаётся в KV
  (`codesage:github:<userId>`); наружу отдаётся только логин (`GET /api/github/connection`,
  POST/DELETE — подключить/отключить). Push (`POST /api/github/push`) — Git Data API:
  blob на файл → tree без `base_tree` (точный снимок, удаления тоже уезжают) → commit → ref
  (`force: false`, при ушедшей вперёд ветке `409 conflict`); пустой репозиторий (`409 Git Repository
  is empty`) — это «ветки ещё нет», первый коммит без родителя. Pull (`POST /api/github/pull`) —
  `git/trees?recursive=1` + blobs в base64; в песочницу попадает только текст форматов воркспейса
  (`isPushablePath`: без `.env`, `node_modules`, сборок и бинаря), перед заменой файлов —
  авточекпоинт. Правила путей, разбор `owner/repo` или ссылки и лимиты (`MAX_PUSH_FILES` 400,
  `MAX_PUSH_BYTES` 1,5 МБ) — `src/lib/github/repo.ts` (чистый, общий для сервера и UI).
- **GitHub (репозиторий, Pages, сборки)**: `POST /api/github/repos` создаёт пустой репозиторий
  (приватный по умолчанию), `GET` — список `owner/repo` для подсказки; `POST /api/github/pages`
  включает Pages (`build_type: "workflow"` без ветки — режим Actions, с `branch` — раздача ветки);
  `GET /api/github/runs` — последние запуски Actions, артефакты свежего и адрес Pages;
  `GET /api/github/artifact` стримит zip артефакта (APK `app-debug-apk`) — ссылка работает только
  у вошедшего аккаунта, токен в браузер не уходит. Файлы `.github/workflows/*.yml` требуют scope
  `workflow`: права из `x-oauth-scopes` проверяются до загрузки blob-ов, отказ GitHub с «workflow»
  в `message` даёт код `workflow_scope`. Агент публикует инструментами `github_create_repo`,
  `github_push`, `github_enable_pages`, `github_check_build` (`src/lib/ide/tools/github.ts`,
  исполняет `executor.ts` через `src/lib/client/github.ts`); публикующие вызовы всегда спрашивают
  подтверждение (`PUBLISH_TOOLS` в `src/lib/client/agent-settings.ts`).
- **Редактор**: Monaco из локальной раздачи `/monaco/vs` (без CDN), вкладки (≤ 12), настройки
  (шрифт 10–24, таб 2–8, wrap, minimap, тема, автосохранение), F12 через индекс символов,
  форматирование lazy Prettier, поиск/замена по проекту, файловые операции в проводнике.
- **Экспорт и импорт**: ZIP (`fflate`, без `.env`/`.git`/`node_modules`), папка на диске через
  File System Access API (`folder-access.ts`: ≤ 600 файлов, 400 000 символов/файл; handle в IndexedDB),
  импорт проекта — ≤ 600 файлов, 160 КБ/файл, 4 МБ всего. Папка и импорт берут все текстовые файлы
  воркспейса, включая тесты и `.d.ts`; пропускаются только зависимости, сборки, тулчейны и
  сгенерированные ассеты (`public/monaco`, `public/wasm`, `public/esbuild`).
- **Проект с нуля** — `project-templates.ts`: «Лендинг», React+TS, TS, JS, HTML, Python, а в
  `project-templates-apps.ts` — «Пустой» (только README), «ТГ-бот: чат» (Node.js + grammY,
  `test/reply.test.js` и `.github/workflows/ci.yml`), «ТГ-бот: мини-приложение» (Mini App с
  Telegram SDK + `.github/workflows/pages.yml`) и «APK (Android)» (Capacitor: `www/`,
  `capacitor.config.json`, `.github/workflows/android.yml` с `gradlew assembleDebug` и
  `upload-artifact`). Шаблон проходит тот же `/api/project/analyze` и маскер, стартовые файлы —
  первый чекпоинт; `STARTER_STYLES` (вынесены в `project-template-styles.ts`) дают дизайн-токены,
  «Лендинг» собирает hero, карточки, шаги, FAQ. APK в браузере не собирается — это делают
  Actions после push из панели «GitHub».
- **Ключи состояния в браузере**: `codesage:projects:v1`, `codesage:project-meta:<id>`,
  `codesage:project:<id>` (файлы), `codesage:project-session`, `codesage:workspace-mode`,
  `codesage:workspace-layout`, `codesage:editor-tabs:v1`, `codesage:theme`, `codesage:learning-progress`.

## 8. Наставник и учебный план

| Слой | Что | Где |
|---|---|---|
| Маршрут | темы → юниты → шаги (`check`: `manual`/`tests`/`preview`, `xp`) | `packages/content/src/curriculum` |
| План сессии | шаги под проект/задачу, статусы, попытки, `hintLevel`, токены | KV `plan:{sessionId}`, `repository.ts` + `plan-store.ts` |
| Прогресс | XP, уровень (120 XP), стрик по UTC-дням, закрытые ключи | localStorage → `learning_progress` через `/api/progress`, мерж `mergeProgress` |
| Отчёт преподавателя | сдачи, попытки, где застряли | `submissions` в Postgres |

```
студент спрашивает ─► POST /api/mentor/chat
   │  план сессии из KV (startFromCurriculum / getPlan)
   ├─ recordAttempt: attempts+1, hintLevel = min(attempts, 5), exhausted при attempts > FREE_ATTEMPTS (3)
   ├─ HINT_LEVELS[level] + buildStudentDynamicPrompt(userCode, attempts, error) → промпт
   └─ SSE-стрим ответа; с 3-й попытки наставник может выдать готовый код markdown-блоком
      (SEARCH/REPLACE в учебном контуре не применяется автоматически)
```

- Уровни подсказок 1–5 (`content/tutor/hints.ts`): класс проблемы → локализация → файл/функция →
  проблемный кусок → готовое решение.
- Закрытие шага идемпотентно: повторный `done` XP не начисляет; `applyDoneSeqs` догоняет
  расхождения после перезагрузки.
- XP/уровень/стрик (`src/lib/core/plan/progress.ts`): `registerStep` не даёт XP дважды по ключу,
  `touchStreak` растёт на следующий день и сбрасывается после пропуска, `mergeProgress` берёт XP —
  максимум, ключи — объединение, а стрик — у снимка с более свежим `lastActiveDay`.
- `/app` («Маршрут») убран: ручные шаги маршрута в UI не закрываются, XP и стрик растут от решённых
  задач практики (ключи `task:<id>`); маршрут остался данными для плана наставника.

## 9. Личная практика: генератор задач

```
/tasks ─► TaskGenerator (только Pro/Team/«Тестировщик», иначе 403 task_generation_required)
   │ POST /api/lessons/generate { difficulty: junior|middle|senior, language, prompt? }
   │   response_format: json_object, thinking: disabled, без явного max_tokens (провайдер даёт 8K)
   │   rate limit LESSONS_RATE_LIMIT; токенная квота не тратится; ключ DeepSeek — лениво
   ▼
GeneratedLesson { title, description, files[], entryFile, testCases[], difficulty, language }
   │ saveGeneratedTask → localStorage codesage:generated-tasks:v1 (≤ 8 задач)
   ▼
/tasks/generated/[id]/solve ─ GeneratedTaskWorkspace ─ TaskWorkspace
   │ «Проверить» → runGeneratedTask (src/lib/sandbox/generated-run.ts):
   │   браузерный esbuild-wasm собирает файлы и тесты, исполняет в песочнице страницы
   ▼
все проверки зелёные → recordCompletedStep({ key: 'task:<id>', xp: taskXp(severity) })
```

- Задача из генератора не хранится в БД: `normalizeRecord` при чтении заново прогоняет файлы и
  тесты через те же валидаторы путей и размеров, что API (`assignment-logic.ts`).
- `/tasks` показывает сохранённые задачи (`listGeneratedTasks`) с отметкой «решено»; каталога
  статических задач больше нет — от него остались только справочники (`categoryLabels`,
  `severityLabels`, `TASK_XP`: critical 40, major 30, minor 20).

## 10. Классы, задания и сдачи

```
преподаватель ── /classes ── создать класс (invite_code, 8 символов)
      │                         └─ /classes/[id]/assignments/new: конструктор задания (+ агент-черновик
      │                            через POST /api/lessons/generate — сессия + role=teacher)
      ▼
assignments { title, description, starterFiles[], hiddenTests[], stack, allowCreateFiles,
              allowMultipleSubmissions, dueDate }        (class_members.role: teacher | student)
      │
студент ── /classes/join (код) ── открывает задание в песочнице (режим задания, assignmentId)
      │ POST /api/assignments/[id]/submission { files[] }
      ▼
сервер: 1) членство и принадлежность файлов заданию
        2) прогон скрытых тестов ДО записи (hidden-tests.ts)
           ├─ провал        → 422 tests_failed, status = 'failed' (в «сдано X из Y» не считается)
           ├─ ошибка раннера → 503
           └─ зелёные       → запись/обновление строки (unique assignment_id + student_id),
                              status = 'passed', report.tests = результаты, report.attempts += 1
        3) принятая работа при allowMultipleSubmissions = false → 409 locked; failed пересдать можно
```

- Скрытые тесты (`src/lib/server/hidden-tests.ts`, только сервер): `esbuild-wasm` собирает каждый
  файл в CJS, `node:vm` исполняет модуль и harness в **разных** контекстах; в контекст модуля не
  попадают `expect`, `__scope` и функции основного realm — подменить проверку нельзя. Таймауты:
  1 000 мс тест, 1 500 мс модуль, 6 000 мс сдача; экспортов ≤ 200.
- Запуск esbuild-wasm в serverless: `sync-wasm.js` кладёт копию пакета в `apps/web/.runtime/esbuild-wasm`
  (там же `esbuild.wasm` и `wasm_exec_node.js`, которые пакет читает с диска в рантайме),
  `next.config.ts` включает её в трейс `/api/assignments/**` через `outputFileTracingIncludes`,
  `hidden-tests.ts` грузит копию через `createRequire` (фолбэк — обычный `import('esbuild-wasm')`).
  `process.cwd()` в функциях Vercel — это `apps/web` (лаунчер делает `process.chdir`), поэтому
  относительные пути `public/wasm` и `.runtime/...` работают и в облаке.
- Тесты отдаются только преподавателю (студенту чужое задание — 404). Полный отчёт (диалог с
  наставником, токены, попытка на шаге, результаты) — `GET /api/assignments/[id]/submission/[submissionId]`,
  только teacher. Агента в режиме задания нет, поэтому отчёт пишет `useMentorChat` через
  `appendMentorTurn`: `report.requests`, `report.usage` и `report.mentor` (попытка, уровень подсказки,
  исчерпание); подписи в `SubmissionReport` — про наставника.
- Лимиты формы (`assignment-logic.ts`): 20 файлов, 40 000 символов/файл, 200 000 всего, ≤ 10 тестов,
  4 000 символов/тест. `stack` и `allowMultipleSubmissions` обязательны вместе с тестами и стартовыми файлами.
- Анти-чит (`anti-cheat.ts` + `use-assignment-monitor`): время, вставки, копирования — сигналы в
  `report.attempts`, сдачу не блокируют. Экспорт: CSV по классу с BOM, JSON по сдаче (`report-export.ts`).
- Дашборд преподавателя `/classes/[id]/dashboard`: метрики считает чистая функция `buildClassDashboard`
  (`src/lib/classes/dashboard.ts`), без хардкода и без содержимого скрытых тестов.
- Режим задания в агенте: `withAssignmentPolicy` — только файлы задания, без терминала/коммитов,
  квота не списывается.

## 11. Аккаунты, тарифы и квоты

```
регистрация ─► scrypt (node:crypto) ─► users(password_hash, plan='free')
вход        ─► sessions(token_hash SHA-256, expires_at +30 дней) + httpOnly-cookie
запрос      ─► getSessionUser() → users.plan → budgetPlanFromDb → withUnlimitedPlan (env-список)
```

Тарифы (`src/lib/billing/catalog.ts` + `src/lib/core/agent/budget.ts`):

| Тариф | Ключ | Квота в неделю | Что включено |
|---|---|---|---|
| Free | `free` | 300k | песочница, агент/наставник в пределах квоты |
| Standard | `standard` | 2M | то же + ключ вуза (`student_pro`/`student_edu`) |
| Pro | `pro` | 8M | + генерация личных задач (`canGenerateTasks`) |
| Team | `team` | 30M | + генерация задач (старые `generator`-алиасы) |
| «Тестировщик» | `tester` | 30M на аккаунт | всё как Team; не продаётся — включается токеном |
| Безлимит | `unlimited` | 1B (потолок) | внутренний список `CODESAGE_UNLIMITED_USERS` |

- Цены: Standard 690 ₽/мес, Pro 1990 ₽/мес, Team 6990 ₽/мес; докупка +2M за 299 ₽.
- **Лицензии и ключи** (`INSTITUTION_CATALOG` + `institutionQuote(kind, seats)` в `catalog.ts`):
  «Преподаватель» 990 ₽/место (от 1), «ВУЗ» 490 ₽/место (от 30), «Компания» 790 ₽/место (от 5);
  скидка за объём 10/20/30/40% с 20/50/100/200 мест. Продуктовый поток: **ключ лицензии**
  `CODESAGE-LIC-…` (`scripts/licenses-issue.ts` → `license_keys`) покупатель вводит в профиле →
  `activateLicenseClaim` создаёт организацию и `org_licenses` с `owner_user_id` и поднимает тариф
  мест (`budgetPlanFromLicense`). Право вести классы даёт **владение** активной лицензией
  (`hasClassLicense` в `src/lib/server/classes.ts`, `org_licenses.ownerUserId`) или тариф
  «Тестировщик»/безлимит — итог решает `canCreateClasses(plan, hasActiveLicense)` в
  `src/lib/billing/institution.ts`, отказ `403 license_required` до записи в БД. Внутри класса
  преподаватель печатает **личные ключи учеников**: «Имя → Ключ» (`/classes/[id]/keys`,
  `listClassKeys`/`createClassKey`), код генерирует `key-code.ts`, свободное место = `totalSeats −`
  выданные ключи (`licenses.ts`), сверх лицензии `409 no_seats`. Ученик вводит ключ в профиле →
  тариф лицензии, `used_seats + 1` и запись в `class_members` (`student`) сразу в тот класс.
  `keys:generate` остался админским обходом (лицензия без владельца, прав не даёт). Карточки и
  смета — в `PlanPanel` (`/profile#plans`), блок лицензии — в профиле (`GET /api/billing/license`).
- **«Тестировщик» и безлимит печатают ключи без покупки**: `ensureOwnedLicense`
  (`src/lib/server/licenses.ts`) на первом заходе в ключи класса заводит владельцу лицензию по
  шаблону `freeLicenseTemplate` (`FREE_LICENSE_SEATS = 1000`, `FREE_LICENSE_MONTHS = 120`,
  `FREE_LICENSE_PLAN = "pro"`). Ученикам из такой лицензии приходит `pro`, а не `tester` — иначе
  флаг из env утекал бы любому, кто ввёл напечатанный ключ.
- **Активация** (`POST /api/billing/activate`, нужна сессия/`CODESAGE_DEV_USER_ID`): три ветки в
  одном поле — токен тестировщика из `CODESAGE_TESTER_TOKENS` (`isTesterToken`: список через
  запятую, без регистра и пробелов; совпадение → `users.plan='tester'`, не одноразовый, без
  срока), ключ лицензии по префиксу `CODESAGE-LIC-` (`activateLicenseClaim`), иначе одноразовый
  личный ключ `activation_keys` (условный `UPDATE` от гонок, места и срок — `org_licenses`,
  `classId` добавляет ученика в класс).
- **Недельная квота** (`src/lib/server/token-budget.ts`): ключ `codesage:budget:week:<user|ip>:<ISO-неделя>`,
  TTL 8 дней, `safeReadBudget` до вызова модели и `safeChargeBudget` после; в лимит идут только
  «новые» токены (`billableTokens`: промахи кэша + ответ, попадания в кэш — нет). 80% — мягкое
  предупреждение, 100% — 429 с `Retry-After` и предложение докупки.
- **Rate limit** (`safeCheckRateLimit` → `KvStore.incr`, окно 60 с): таблица лимитов — в `HARDCODE.md`;
  без Redis работает скользящий лимит в памяти инстанса.
- **Генератор задач квоту не тратит**: доступ решает тариф (`/api/tasks/quota` отдаёт `unlimited`
  для Pro/Team/tester, остальным — 403).

Схема БД (`apps/web/src/db/schema.ts`, Drizzle, драйвер `neon-http` без интерактивных транзакций):

```
users ─┬─1:1─ learning_progress (xp, completed_keys JSON, streak_days, last_active_day)
       ├─1:N─ sessions (token_hash PK, expires_at)
       ├─1:N─ class_members (role: teacher|student) ──N:1─ classes (invite_code, owner_id)
       ├─1:N─ submissions ──N:1─ assignments (starter_files, hidden_tests, stack, allow_*)
       └─1:N─ activation_keys (class_id, label, is_used, used_by_user_id, used_at)
organizations ─1:N─ org_licenses (kind, plan, owner_user_id, total_seats, used_seats, valid_until) ─1:N─ activation_keys
license_keys (key_code, kind, plan, seats, months, is_used, used_by_user_id) — ключи лицензий до погашения
```

- `activation_keys.class_id` — класс, куда попадёт ученик после активации личного ключа; `label` —
  имя, которое видит преподаватель в списке ключей класса.

- `submissions` уникален по `(assignment_id, student_id)`; `report` — JSON с диалогом наставника
  (`requests`), `usage`, `mentor` (попытка на шаге), результатами тестов и `attempts`.
- Многошаговые записи — `db.batch` или условный `UPDATE` (транзакций у `neon-http` нет).
- Изменения схемы требуют `pnpm --filter @codesage/web run db:push` против `apps/web/.env.local`.

## 12. Бот поддержки

```
/support ─► POST /api/support/chat { messages[] }
   │ 1) matchFaq (src/lib/support/knowledge.ts) — детерминированный ответ по SUPPORT_FAQ
   │    (цены, квоты, ключи вуза, классы, прогресс, форматы, ошибки 429/503). Ноль токенов.
   │ 2) промах FAQ → DeepSeek: safeReadBudget → safeChargeBudget, SUPPORT_RATE_LIMIT,
   │    SUPPORT_MAX_TOKENS (800), история ≤ SUPPORT_MAX_MESSAGES (6), temperature 0.2, thinking disabled
   └─ цифры в ответах и системном промпте берутся из catalog.ts / budget.ts, а не пишутся руками
```

Новые темы добавляются в `SUPPORT_FAQ` и `SUPPORT_SYSTEM_PROMPT`, а не в роут.

## 13. Страницы и API

**Страницы**

| Путь | Что |
|---|---|
| `/`, `/how-it-works`, `/security`, `/pricing`, `/business` | основной лендинг (`src/landing/pages/classic`); `/landing` (+ `/landing/*`) — вариант v2 со своим `StyleSwitch` |
| `/home` | главный экран: проекты на устройстве, классы, аккаунт, XP/стрик, тариф |
| `/projects`, `/project/new` | список проектов и импорт/создание с нуля |
| `/project` | воркспейс: полный (3 панели) или минималистичный (`MinimalWorkspace`) |
| `/classes`, `/classes/[id]`, `/classes/[id]/dashboard`, `/classes/[id]/assignments`, `/classes/[id]/assignments/new`, `/classes/[id]/reports` | классы: список, карточка, дашборд преподавателя, задания, конструктор, отчёты; старый `/classes/[id]/admin` редиректит в конструктор |
| `/profile` | аккаунт, `PlanPanel` (`#plans`), XP/стрик, активация ключа/токена |
| `/settings` | тема, контур, автономность и подтверждения агента, режим воркспейса, сбросы |
| `/tasks`, `/tasks/generated/[id]/solve` | практика: генератор + сохранённые задачи, песочница задачи |
| `/support` | чат поддержки |
| `/login`, `/register` | вход и регистрация (одна колонка, без сайдбара) |
| редиректы (`next.config.ts`) | `/playground` → `/project`, `/app` → `/home` |

**API**

| Роут | Назначение |
|---|---|
| `POST /api/agent/chat` | SSE-раунд агента (`stream: true`): контекст, инструменты, квота; `403 tutor_only` в учебном контуре/задании |
| `POST /api/agent/browser` | DOM-агент: `mode: plan` / `mode: report` |
| `GET/POST /api/agent/history` | история и факты сессии в KV |
| `POST /api/agent/plan` | общий план: `ensure` (один вызов модели) / `advance` / `reset` |
| `POST /api/mentor/chat` | SSE-стрим наставника на плане сессии |
| `GET /api/plan/next`, `POST /api/plan/step` | учебный план сессии (KV) |
| `POST /api/project/analyze` | скелет проекта + маскер (L1) |
| `GET/POST /api/progress` | снимок прогресса и мерж/шаг (Postgres `learning_progress`) |
| `/api/auth/{register,login,logout,me}` | сессии, `PATCH /api/auth/me` — профиль |
| `/api/classes`, `/api/classes/join`, `GET /api/classes/[id]`, `/reports`, `/dashboard` | классы, отчёты, дашборд |
| `GET/POST /api/classes/[id]/keys` | личные ключи учеников: список + остаток мест, выдача «Имя → Ключ» (teacher) |
| `/api/assignments`, `/api/assignments/[id]`, `…/submission`, `…/submission/[submissionId]` | задания, сдача, полный отчёт |
| `POST /api/lessons/generate` | черновик задания (teacher) или личная задача (Pro/Team/tester) |
| `GET /api/tasks/quota` | доступ к генератору задач (`unlimited` для Pro/Team/tester, иначе 403) |
| `POST /api/billing/activate` | активация: токен тестировщика, ключ лицензии или личный ключ ученика |
| `GET /api/billing/license` | лицензии владельца: вид, места, срок (профиль) |
| `GET/POST/DELETE /api/github/connection` | подключение GitHub: статус (логин, без токена), сохранить PAT в KV, отключить |
| `GET /api/github/oauth/start`, `GET /api/github/oauth/callback` | вход кнопкой через GitHub OAuth App (state в cookie, обмен кода на токен → KV) |
| `POST /api/github/push` | снимок файлов песочницы → коммит в ветке (Git Data API, быстрая перемотка) |
| `POST /api/github/pull` | файлы ветки → песочница (только текст форматов воркспейса) |
| `GET/POST /api/github/repos` | список репозиториев пользователя; создать пустой (приватный по умолчанию) |
| `POST /api/github/pages` | включить GitHub Pages (режим Actions или ветка), вернуть адрес |
| `GET /api/github/runs` | последние запуски Actions, артефакты свежего и адрес Pages |
| `GET /api/github/artifact` | стрим zip-артефакта сборки (APK) вошедшему пользователю |
| `POST /api/support/chat` | поддержка: FAQ → LLM под общей квотой |

## 14. Инварианты логики (коротко)

1. `cachePrefix` — первый system-месседж, не меняется никогда; правка промпта = отдельный коммит.
2. Сервер — единственный источник правды по контуру: `filterTools`, `enforceSystemMessages`, `isAgentAvailable`.
3. Любой LLM-роут (кроме `/api/lessons/generate`) зовёт `safeReadBudget` до модели и `safeChargeBudget` после.
4. Квота и лимиты — только через `KvStore.incr` (`INCRBY`), не get+set.
5. Секреты провайдеров и KV-токены — только в серверных модулях, не в `"use client"` даже транзитом.
6. Сдача идемпотентна (unique `assignment_id + student_id`), скрытые тесты идут до записи, отчёт — только teacher.
7. Контент — данные: расширения форматов, задачи, маршрут и подсказки живут в реестрах/пакете, а не в `if` по коду.
8. Новый хардкод — именованная константа + строка в `HARDCODE.md`; что должно меняться без выкладки — env.
9. Правила проекта (`AGENTS.md`, `HARDCODE.md`, `.codesage/rules.md`) — третье system-сообщение, а не часть `cachePrefix`; пути валидирует сервер.
10. Создавать классы может только владелец активной лицензии (`org_licenses.ownerUserId`) или «Тестировщик»; личный ключ ученика прав вести классы не даёт, а место в лицензии занимается в момент выдачи ключа.
11. Токен GitHub живёт только в KV на сервере: клиент видит логин, а не PAT; push/pull идут через серверный мост по Git Data API, `.env` и служебные каталоги не уезжают и не забираются.

Полные правила с «граблями» — в [`AGENTS.md`](./AGENTS.md).

## 15. Тесты и гейт

- Vitest: **111 файлов / 911 тестов** (`pnpm test` из корня или `cd apps/web && npm test`).
  Покрыты чистые слои: агент (runner, tool-runner, patches, action-guard, loop-guard, history,
  tool-args, tool-call-stream, project-rules), план и прогресс, форматы и парсер, маскер, диффы,
  IDE (compiler, graph, symbols, browser plan/run/snapshot, persistence, git-engine, zip/folder),
  billing/plan и инстанции-лицензии (`institution`), классы (assignment-logic, dashboard,
  hidden-tests, test-results, anti-cheat), server (kv, rate-limit, token-budget, chat-store,
  password, github-мост на подменённом `fetch`), github/repo, шаблоны проектов, support/knowledge,
  landing/style-switch.
- Гейт перед коммитом: `pnpm check-types` → `pnpm lint` → `pnpm test` → `pnpm build`;
  отдельно `pnpm --filter @codesage/web run licenses:check` (лицензии по `node_modules`). В CI
  (`.github/workflows/ci.yml`) этот же набор идёт на push в `main`, PR и вручную.
- Тест кэш-префиксов: `pnpm --filter @codesage/web run test:cache`; оценка стоимости агента:
  `pnpm --filter @codesage/web run cost:agent`.





