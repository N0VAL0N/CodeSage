# CodeSage — план рефакторинга ядра агента

> Цель файла — выйти из цикла «починили симптом → новый симптом». Сначала
> фиксируем поведение тестами и тонкими чистыми модулями, затем распиливаем
> перегруженные файлы. Поведенческие фиксы и рефакторинг не смешиваются в одном
> коммите.

## 1. Что уже исправлено (поведенческий слой)

Этот блок — опора для следующих изменений; не ломать инварианты.

- **Аргументы инструментов** — `src/lib/core/agent/tool-args.ts`:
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
- **Парсер стрима** — `src/lib/core/llm/client.ts`: `AgentStreamToolCall`
  получил `rawArgs/argumentError`; `request.ts` и `route.ts` их пробрасывают.
  `path` больше не теряется из-за оборванной строки.
- **Закрытие шага** — `src/lib/core/agent/runner.ts`: `stepHasAction` ставится
  только после успешного результата, `lastToolFailed` запрещает закрывать шаг
  текстом после ошибки; заглушка дополнительно перепроверяется по VFS после
  `create_file`.
- **Петли** — `src/lib/core/agent/loop-guard.ts`: thinking/semantic/output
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

## 3. Целевая архитектура (куда распиливать)

Сейчас `runner.ts` ~1300 строк и совмещает пять ролей. Предлагаемое деление:

1. **`agent/tool-args.ts`** (готово) — парсинг/валидация аргументов.
2. **`agent/loop-guard.ts`** (готово) — чистые детекторы петель.
3. **`agent/history.ts`** — оставить только гигиену истории и ContextPolicy;
   вынести `needsThinkingFallback`/reasoning-политику в `agent/reasoning.ts`
   при следующем касании.
4. **`agent/run-loop.ts`** — цикл раундов «запрос → текст/tool_calls → recovery»;
   без VFS и без UI.
5. **`agent/tool-runner.ts`** — исполнение батча tool_calls, guard'ы
   (`readPaths`, preview/snapshot, commit limit), обновление `StepState`.
6. **`agent/step-state.ts`** — `StepState { hasAction, hasProductiveAction,
   lastToolFailed, actionRetries, loopRecoveries, reasoningHistory }` с чистыми
   переходами; сейчас это 10 локальных `let` в `runAgent`.
7. **`agent/patches.ts`** — применение/сопоставление live-патчей; сейчас
   `applyOnePatch`/`consumeLivePatches` живут в runner.
8. **`ide/tools/executor.ts`** — оставить диспетчер; проверки файлов/контента
   вынести в `ide/tools/file-guards.ts` (чистые функции).
9. **`app/api/agent/chat/route.ts`** — оставить HTTP/SSE; сборку сообщений,
   compaction и reasoning-fallback вынести в `server/agent-turn.ts`.
10. **UI** — `use-agent-chat.ts` уже большой: разделить `submit` на
    `prepareTurn`, `runTurn`, `finalizeTurn`.

## 4. Порядок работ

- **Фаза 0 (сделано):** поведенческие фиксы + регрессии:
  `tool-args.test.ts`, `loop-guard.test.ts`, `history.test.ts`, новые кейсы
  `runner.test.ts` / `executor.test.ts`.
- **Фаза 1:** вынести `StepState` и `tool-runner` из `runner.ts` **без изменения
  поведения**; тесты `runner.test.ts` — единственный критерий. Отдельный коммит.
- **Фаза 2:** вынести `run-loop` (запрос/recovery/loop) и `patches`; покрыть
  оставшиеся ветки тестами SSE loop/stagnation.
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
6. **Гейт перед push:** `npx tsc --noEmit` → `npm run lint` → `npm test` →
   `npm run build`.
7. **Не тащить сторонние плагины целиком** (pi-loop-police, deepseek-bridge,
   multi-agent): переносить только логику, нативно под SSE/типы CodeSage.

| `deepseek-bridge` | KV-кэш `reasoning_content` по `sessionId + callId`; патч missing-полей до отправки; fallback `thinking: disabled` уже есть | 2 | после стабилизации текущих фиксов |
| `deepseek-multi-agent-plugin` | ContextPolicy уже в `history.ts`; вынести в настройки сессии/контура, если понадобится | 2 | вместе с рефакторингом истории |
| `Reasonix` cache-first | три региона: immutable prefix, append-only log, volatile scratch; проверить, что динамика не попадает в префикс | 2 | при следующем замере cache hit |
| `deepseek-team` субагенты | изолированные воркеры, read-only по умолчанию, FIFO-очередь, отдельный ключ, координатор коммитит | 3 | только после распила runner/исполнителя |
| `cn-models-mcp` | `consult_agent` при stagnation: второй opinion (DeepSeek/Kimi/GLM/Qwen) + сравнение цены | 3 | после появления бюджета на второй вызов |
| Технический долг | top-up credit endpoint, миграция legacy `pro → standard`, изоляция `node:vm`, гостевая квота по IP, Neon → Timeweb, `vitest.config.mts` `__dirname → import.meta.dirname` | 2–3 | отдельными задачами |
