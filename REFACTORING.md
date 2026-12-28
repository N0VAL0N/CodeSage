# CodeSage — план рефакторинга ядра агента

> Цель файла — выйти из цикла «починили симптом → новый симптом». Сначала
> фиксируем поведение тестами и тонкими чистыми модулями, затем распиливаем
> перегруженные файлы. Поведенческие фиксы и рефакторинг не смешиваются в одном
> коммите.

## 1. Что уже исправлено (поведенческий слой)

Этот блок — опора для следующих изменений; не ломать инварианты.

- **Аргументы инструментов** — `apps/web/src/lib/core/agent/tool-args.ts`:
  - `parseToolArguments`: пустая строка = `{}`; непустая обязана быть полным
    JSON-объектом. Неполный JSON не превращается в `{}` и не исполняется.
  - `validateToolCallBeforeExecution`: `create_file`/`delete_file`/`read_file`
    без `path` получают явный текст для модели; `create_file` без `content`
    тоже отклоняется.
  - `isPlaceholderContent`: `placeholder`, `TODO`, `TBD`, `заглушка` и файлы
    короче 10 символов не создаются. `executor.ts` проверяет это после защиты
    существующего файла (чтобы «уже есть» не подменялось).
  - `formatToolArgsForLog`: в SSE/события уходят полные `args`, а для битого
    JSON — `rawArgs` + `argumentError`.
- **Парсер стрима** — `apps/web/src/lib/core/agent/tool-call-stream.ts`:
  `ToolCallAccumulator` копит дельты и валидирует их только в `finalize()`,
  после закрытия потока и `finish_reason`. `tool_calls` исполняются только при
  `finish_reason: tool_calls` (или `null` у провайдера без поля); `length` даёт
  `truncated` без вызова, `stop` с недособранными вызовами — `incomplete`.
  `AgentStreamToolCall` с `rawArgs/argumentError` реэкспортируется из
  `llm/client.ts`; `request.ts` и `route.ts` пробрасывают `truncated`.
- **Лимит файла и `append_file`** — `tool-args.ts`: `MAX_FILE_CHUNK_CHARS =
  10 000`, `oversizedFileMessage`, `isFileTooLargeError`; лимит применяется к
  `append_file` и к `create_file` с `overwrite: true`, а новый файл пишется
  одним `create_file` любого размера. `append_file` добавлен в
  `fs.ts`, `executor.ts`, `registry.ts`, `types.ts` и только для `dev_solo`
  (в задании — при `allowCreateFiles`); `looksLikePatch` вынесен в
  `apps/web/src/lib/ide/tools/file-guards.ts`.
- **Постраничное чтение и обрезка** — `apps/web/src/lib/ide/file-page.ts`
  (`FILE_PAGE_CHARS = 6 000`, `takeFilePage`, `filePageNote`): `read_file`
  принимает `offset`/`limit`, `cat` отдаёт страницу и пишет «вывод cat
  обрезан… Не повторяй cat — read_file с offset». `ContextPolicy`
  (`history.ts`) режет сообщение с подписью «обрезано: показано M из N».
  `readPaths` различает страницы ключом `путь#offset` (`readKey`),
  `forgetFileReads`/`forgetCatPath` сбрасывают их после правки, `dedupeFileReads`
  учитывает offset; повторный `cat` ловит `catPaths` и отдаёт
  `repeatedCatText` вместо того же текста.
- **Лимит вывода и обрыв** — `llm/client.ts`: `agentMaxTokens()` (env
  `AGENT_MAX_TOKENS`, дефолт 8 000) для стрима и JSON-фолбэка. Раннер при
  `truncated` один раз (`MAX_TRUNCATION_RETRIES = 1`) просит разбить большой
  вызов; повтор слишком большого вызова после ошибки валидатора получает
  `truncationRecoveryMessage()` вместо бесконечного цикла.
- **`StepState`** — `apps/web/src/lib/core/agent/step-state.ts`: флаги шага
  (`hasAction`, `hasProductiveAction`, `lastToolFailed`), счётчики мутаций,
  предпросмотра/снимка, коммитов, обрывов и повторов собраны в один класс с
  чистыми переходами; `runner.ts` использует его вместо десяти локальных `let`.
- **Закрытие шага** — `apps/web/src/lib/core/agent/runner.ts`: `stepHasAction` ставится
  только после успешного результата, `lastToolFailed` запрещает закрывать шаг
  текстом после ошибки; заглушка дополнительно перепроверяется по VFS после
  `create_file`.
- **Петли** — `apps/web/src/lib/core/agent/loop-guard.ts`: thinking/semantic/output
  петли (стрим обрывается, SSE `loop_detected`), stagnation по Jaccard за 4 хода,
  `re_derived_reasoning`, tool-call loop по отпечатку «имя + args», file read
  ceiling (20), recovery-сообщения (`MAX_LOOP_RECOVERIES = 2`).
- **DeepSeek reasoning bridge** — `history.ts` + `chat-store.ts` + `runner.ts` +
  `use-agent-chat.ts`: `reasoning_content` сохраняется в `AgentMessage` и KV,
  возвращается в assistant(tool_calls) следующего раунда; если старые
  assistant-сообщения без reasoning — `needsThinkingFallback` выключает
  `thinking` на этот раунд (fallback вместо 400).
- **ContextPolicy** — `history.ts`: `window = 48`, `maxChars = 8 000`,
  `hideOwnStatements`; применяется после Auto Compact и **никогда** не трогает
  ведущий system-префикс (`cachePrefix`).
- **Кэш-инвариант** — `buildSystemMessages`/`prepareHistory`/`applyContextPolicy`
  проверены тестами: первый system-месседж байт-в-байт; `planDigest` остаётся
  метаданными и в контекст не попадает.

## 2. Что не сделано и лежит в бэклоге

| Идея | Что взять | Приоритет | Когда делать |
|---|---|---|---|
| `deepseek-bridge` | KV-кэш `reasoning_content` по `sessionId + callId`; патч missing-полей до отправки; fallback `thinking: disabled` уже есть | 2 | после стабилизации текущих фиксов |
| `deepseek-multi-agent-plugin` | ContextPolicy уже в `history.ts`; вынести в настройки сессии/контура, если понадобится | 2 | вместе с рефакторингом истории |
| `Reasonix` cache-first | три региона: immutable prefix, append-only log, volatile scratch; проверить, что динамика не попадает в префикс | 2 | при следующем замере cache hit |
| `deepseek-team` субагенты | изолированные воркеры, read-only по умолчанию, FIFO-очередь, отдельный ключ, координатор коммитит | 3 | только после распила runner/исполнителя |
| `cn-models-mcp` | `consult_agent` при stagnation: второй opinion (DeepSeek/Kimi/GLM/Qwen) + сравнение цены | 3 | после появления бюджета на второй вызов |
| Технический долг | top-up credit endpoint, миграция legacy `pro → standard`, изоляция `node:vm`, гостевая квота по IP, Neon → Timeweb, `vitest.config.mts` `__dirname → import.meta.dirname` | 2–3 | отдельными задачами |

## 3. Целевая архитектура (куда распиливать)

После Phase 1 `runner.ts` — ~890 строк (было ~1300) и по-прежнему держит цикл
раундов, сборку истории и финализацию текста. Предлагаемое деление:

1. **`agent/tool-args.ts`** (готово) — парсинг/валидация аргументов, лимит
   `create_file`/`append_file`.
2. **`agent/tool-call-stream.ts`** (готово) — сборка tool_calls из дельт,
   `finish_reason`, `truncated/incomplete`.
3. **`agent/loop-guard.ts`** (готово) — чистые детекторы петель.
4. **`agent/step-state.ts`** (готово) — флаги шага и счётчики мутаций/повторов
   с чистыми переходами; `runner.ts` больше не держит их в локальных `let`.
   `loopRecoveries`/`reasoningHistory`/`previousToolSignature` пока остались в
   замыкании раннера — перенести вместе с `run-loop`.
5. **`ide/tools/file-guards.ts`** (готово) — `looksLikePatch`; сюда же
   переносить следующие чистые проверки файлов.
6. **`agent/reminders.ts`** (готово) — `AgentPlanStepContext`, формулировки шага
   и напоминания `buildActionReminder`/`buildReadOnlyReminder`/
   `buildFailureReminder`; `runner.ts` реэкспортирует тип для прежних импортов.
7. **`agent/tool-events.ts`** (готово) — `AgentToolEvent`, `AgentToolCall` и
   `notifyTool`; `runner.ts` реэкспортирует типы для прежних импортов.
8. **`agent/tool-runner.ts`** (готово) — исполнение батча tool_calls, guard'ы
   (`readPaths`, preview/snapshot, commit limit, file read ceiling), обновление
   `StepState`; `MAX_RUN_COMMITS` живёт здесь, `runner.ts` реэкспортирует.
   `runner.test.ts` + `tool-runner.test.ts` — критерий поведения.
9. **`agent/history.ts`** — оставить только гигиену истории и ContextPolicy;
   вынести `needsThinkingFallback`/reasoning-политику в `agent/reasoning.ts`
   при следующем касании.
10. **`agent/run-loop.ts`** — цикл раундов «запрос → текст/tool_calls → recovery»;
    без VFS и без UI.
11. **`agent/patches.ts`** (готово) — `DEFAULT_PATCH_FILE`, `applyOnePatch`,
    `applyPatches`, `consumeLivePatches`, типы `AppliedPatch`/`AgentPatchEvent`/
    `LivePatchApplication`; `runner.ts` реэкспортирует публичные типы.
    `patches.test.ts` + `runner.test.ts` — критерий поведения.
12. **`app/api/agent/chat/route.ts`** — оставить HTTP/SSE; сборку сообщений,
    compaction и reasoning-fallback вынести в `server/agent-turn.ts`.
13. **UI** — `use-agent-chat.ts` уже большой: разделить `submit` на
    `prepareTurn`, `runTurn`, `finalizeTurn`.

## 4. Порядок работ

- **Фаза 0 (сделано):** поведенческие фиксы + регрессии:
  `tool-args.test.ts`, `loop-guard.test.ts`, `history.test.ts`,
  `tool-call-stream.test.ts`, `step-state.test.ts`, новые кейсы
  `runner.test.ts` / `executor.test.ts`.
- **Фаза 1 (сделано):** `StepState`, `tool-call-stream`, `tool-events`,
  `tool-runner` (батч tool_calls и guard'ы), `patches`, `reminders` и
  `file-guards` вынесены без изменения поведения; `runner.test.ts`,
  `tool-runner.test.ts` и `patches.test.ts` — критерий.
- **Фаза 2:** вынести `run-loop` (запрос/recovery/loop,
  `loopRecoveries`/`reasoningHistory` в `StepState`); покрыть оставшиеся ветки
  тестами SSE loop/stagnation.
- **Фаза 3:** `server/agent-turn.ts` для route; убрать дублирование
  `parseToolArguments`/`needsThinkingFallback`/`applyContextPolicy`.
- **Фаза 4:** `use-agent-chat` — выделить `prepareTurn/runTurn/finalizeTurn`;
  проверить, что минималистичный и полный воркспейс используют один контракт.
- **Фаза 5:** бэклог из таблицы выше по одному пункту на коммит.

## 5. Правила против «хождения по кругу»

1. **Один симптом — один регрессионный тест.** Сначала тест падает, потом фикс.
2. **Один коммит — одна тема.** Рефакторинг не смешивать с изменением промпта
   (промпт меняет кэш-префикс и проверяется отдельно).
3. **Чистая логика — отдельный модуль.** Если функцию можно протестировать без
   fetch/VFS/React — она не должна жить в `runner.ts`/`route.ts`.
4. **Инварианты кэша:** `cachePrefix` первым system-сообщением, `planDigest` в
   KV, динамика только в user/tool-сообщениях.
5. **Любой новый хардкод** — константа с именем + строка в `HARDCODE.md`.
6. **Гейт перед push** (из корня): `pnpm check-types` → `pnpm lint` → `pnpm test` →
   `pnpm build`; без turbo — те же скрипты в `apps/web` (`npm run check-types`, `npm run lint`,
   `npm test`, `npm run build`) и `npm run check-types` в `packages/content`.
7. **Не тащить сторонние плагины целиком** (pi-loop-police, deepseek-bridge,
   multi-agent): переносить только логику, нативно под SSE/типы CodeSage.
