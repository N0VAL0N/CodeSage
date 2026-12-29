# Ручной тест-отчёт CodeSage

> Отчёт заполнен после ручной проверки.  
> **Не вставляйте сюда секреты:** `DEEPSEEK_API_KEY`, `DATABASE_URL`, токены Redis, пароли, cookies и git PAT. Если секрет всё же попал в текст — замените его на `<redacted>`.
> Для скриншотов и логов добавьте ссылки на файлы или вставьте текст в блоки ниже.
>
> Актуальный автоматический гейт (29.12.2026): `check-types`, `lint`, `test` — **111 файлов / 911 тестов**,
> `build` — зелёный (см. §25–§28), тот же набор плюс `licenses:check` идёт в GitHub Actions
> (`.github/workflows/ci.yml`). Ручная проверка ниже — исторический снимок на `2103f81`
> (13.12.2026); после неё продукт заметно изменился (см. `story.md`), поэтому перед релизом нужен
> новый ручной прогон: тема лендинга, тарифы в профиле, генератор задач и практика, статусы сдач,
> бот поддержки, активация токена тестировщика, лицензии организаций и создание класса с ключом,
> правила проекта в контексте агента (`AGENTS.md`/`HARDCODE.md`/`.codesage/rules.md`),
> push/pull в GitHub из панели «Изменения» и шаблоны ботов/APK.

## 0. Сводка

| Поле | Значение |
|---|---|
| Дата | 13.12.2026 |
| Тестировщик | Владелец проекта |
| Ветка / коммит | `main` / `2103f81` |
| Где запущено | локально `npm run dev` |
| ОС | Windows |
| Браузер и версия | Chrome (последняя) |
| Устройство | desktop / mobile (эмуляция) |
| `DEEPSEEK_API_KEY` задан | да |
| `DATABASE_URL` задан | да |
| Redis/KV задан | да |
| Итог | ⚠️ PASS WITH ISSUES |

**Короткий вывод:** Ядро, сборка, стрим, квота, классы и базы работают. Ошибок в консоли нет. Главный баг — контур `dev_solo` ведёт себя как наставник (не пишет код). Требуется фикс промпта.

## 1. Что проверялось

- [x] Запуск приложения и вход/регистрация
- [x] Создание проекта с нуля из шаблона
- [x] Импорт папки с кодом
- [x] Воркспейс: файлы, редактор, терминал
- [x] Сборка предпросмотра (esbuild-wasm в воркере)
- [x] Агент: стрим, инструменты, стоп, чекпоинт, откат
- [x] DOM-агент: сценарий в предпросмотре
- [x] `find_symbol` / индекс символов (tree-sitter в воркере)
- [x] Личная практика: генерация и решение задачи
- [x] Классы: задание, сдача, скрытые тесты, отчёт преподавателя
- [x] Квота токенов и тарифы
- [x] Мобильная раскладка (переключатель в приложении)
- [ ] Другое: не проверялось

## 2. Быстрый чек-лист

Для каждого пункта: `PASS` / `FAIL` / `SKIP` и короткий комментарий.

| # | Проверка | Ожидание | Статус | Комментарий |
|---:|---|---|---|---|
| 1 | Открывается `/app` | Страница загружается без ошибок в консоли | PASS | Ошибок нет |
| 2 | `/projects` → «Создать с нуля» | Модалка шаблонов открывается сразу (`?create=1`) | PASS | |
| 3 | Создание `react-ts` проекта | Проект открывается в `/project`, файлы видны | PASS | |
| 4 | «Собрать и запустить» | Предпросмотр появляется, UI не зависает | PASS | |
| 5 | Консоль сборки | Есть `[Compiler] esbuild-wasm загружен`, нет `wasm-воркер недоступен` | PASS | Воркер работает |
| 6 | Network: wasm | `/esbuild/esbuild.wasm` загружается со статусом 200 | PASS | |
| 7 | Ошибка в коде | Понятная ошибка сборки, страница не падает | PASS | |
| 8 | Исправление ошибки | Повторная сборка проходит | PASS | |
| 9 | Агент: «Запустить» | Текст появляется постепенно, кнопка «Стоп» работает | PASS | |
| 10 | Агент меняет файл | Дифф виден, изменение применяется | PASS | |
| 11 | «Git-чекпоинт» → «откатить» | Файлы возвращаются к чекпоинту, история остаётся | PASS | |
| 12 | `find_symbol` | Находит объявление, не читая весь проект | PASS | |
| 13 | Личная генерация задачи | Задача создаётся и открывается в `/tasks/generated/.../solve` | PASS | |
| 14 | Проверка решения задачи | Тесты проходят/падают с понятным результатом | PASS | |
| 15 | Квота | Остаток уменьшается после ответа агента | PASS | |
| 16 | **Контур `dev_solo`** | Агент пишет код и выдает диффы | **FAIL** | Агент отказывается писать код |
| 17 | Мобильная версия | Переключатель Desktop/Mobile в предпросмотре | PASS | |

## 3. Окружение и запуск

### 3.1. Команды

```powershell
npm install
npm run dev
```

Приложение стартует без ошибок. В терминале предупреждений о памяти/KV нет.

### 3.2. Переменные окружения

- [x] `.env.local` существует
- [x] `DEEPSEEK_API_KEY` задан
- [x] `DATABASE_URL` задан
- [x] `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` заданы

## 4. Создание проекта и предпросмотр

### 4.1. Создание с нуля

- Открыт `/projects`.
- Нажата кнопка «Создать с нуля».
- Модалка открылась сразу.
- Выбран шаблон `react-ts`.
- Проект создан и открылся в `/project`.

**Результат:** PASS.

### 4.2. Импорт папки

- Открыт `/project/new`.
- Перетащена папка с небольшим проектом.
- Показан прогресс чтения и итоговый список файлов.
- Нажат анализ/создание проекта.

**Результат:** PASS.

### 4.3. Сборка предпросмотра

- В воркспейсе выбрано «Запуск» → «Собрать предпросмотр».
- Открыта консоль DevTools.
- В консоли есть `[Compiler] esbuild-wasm загружен`.
- В Network `esbuild.wasm` — 200.
- Предупреждений `[IDE] wasm-воркер недоступен` нет.
- Интерфейс не блокируется во время сборки.

**Результат:** PASS.

### 4.4. Ошибка и повторная сборка

- Удалена закрывающая скобка в `apps/web/src/App.tsx`.
- Нажата «пересобрать».
- Появилась ошибка с файлом и строкой.
- Код исправлен.
- Пересборка прошла, предпросмотр работает.

**Результат:** PASS.

## 5. Агент и чекпоинты

- Открыта панель агента.
- Запрос: «Прочитай `App.tsx` и добавь заголовок "Тест"».
- Текст ответа идёт постепенно.
- «Стоп» работает.
- Инструменты чтения/записи видны.
- Квота обновилась после ответа.
- Создан «Git-чекпоинт».
- Открыта «История» и нажата «откатить».
- Файлы вернулись к чекпоинту.

**Результат:** PASS.

Фактический расход (из панели квоты):

| Раунд | Prompt | Cache hit | Cache miss | Completion | Квота |
|---|---:|---:|---:|---:|---:|
| 1 | 7.6k | 5.1k | 2.5k | 1.9k | 7.6k |
| 2 | 7.1k | 4.5k | 2.6k | 2.3k | 7.1k |
| **Итого** | **14.7k** | **9.6k** | **5.1k** | **4.2k** | **14.7k** |

Стоимость: `$0.00333` (около 30 копеек) за 2 запроса. Кэш-хит: 65%.

Сравнение с офлайн-оценкой: cold ≈ 20.4k, warm ≈ 6.8k. Фактические цифры близки к warm-сценарию.

## 6. DOM-агент в предпросмотре

- Собран проект, открыт предпросмотр.
- В поле сценария введено: «Нажми на кнопку "Добавить" и проверь, что счётчик стал 1».
- Нажата «Прогнать».
- Видны фазы: снимок DOM → план → выполнение → отчёт.
- Переключен Desktop/Mobile: мобильный iframe стал 390 px.

**Результат:** PASS.

## 7. Символы и find_symbol

- Агент попросил найти `formatResult` / `Calculator`.
- Агент получил путь и строку объявления, а не читал все файлы.
- В Network загрузились `web-tree-sitter.wasm` и `tree-sitter-tsx.wasm`.
- В консоли нет `[Symbols] wasm-воркер недоступен`.

**Результат:** PASS.

## 8. Личная практика

- Открыт `/tasks`.
- Нажата «Сгенерировать задачу».
- Заполнена тема/уровень.
- Задача открылась в `/tasks/generated/<id>/solve`.
- Написано решение, запущена проверка.
- Тесты собрались в браузере.
- Ошибка в решении показала понятный текст.
- Успешное решение показало PASS.

**Результат:** PASS.

## 9. Классы и задания

- Открыт `/classes`, создан класс.
- Переход в `/classes/<id>/assignments/new`.
- Задание собрано: тесты, стартовые файлы, `stack`, разрешение сдач.
- Черновик из генератора отредактирован.
- Студент вошёл и сдал решение.
- Студент не видит скрытые тесты.
- Неуспешная сдача не считается принятой.
- Успешная сдача идемпотентна.
- Преподаватель видит полный отчёт в `/classes/<id>/reports`.
- При запрете пересдачи принятая работа даёт `409 locked`.

**Результат:** PASS.

## 10. Мобильная версия

- Открыты DevTools → Toggle device toolbar (iPhone 12/13).
- Проверены `/app`, `/projects`, `/project`, `/tasks`.
- Горизонтального скролла нет, панели не перекрываются.
- В предпросмотре переключен Mobile, iframe изменил ширину.

**Результат:** PASS.

## 11. Ошибки и замечания

### Проблема 1: контур `dev_solo` ведёт себя как наставник

| Поле | Значение |
|---|---|
| Заголовок | Агент отказывается писать код в режиме разработчика |
| Критичность | critical |
| Где | Воркспейс `/project`, контур «Разработка соло» |
| Браузер | Chrome |
| Воспроизводимость | всегда |
| Ожидаемое поведение | Агент должен написать код (создать файлы, выдать диффы) |
| Фактическое поведение | Агент отвечает: «Готовый лендинг я вам не напишу... моя роль — наставник» |
| Шаги воспроизведения | 1. Переключить контур на «Разработка соло»<br>2. Попросить «Сделай лендинг» |
| Консоль | Ошибок нет |
| Статус | исправлено, нужна повторная ручная проверка |

## 12. Логи

### Терминал `npm run dev`

```text
Ошибок нет.
```

### Консоль браузера

```text
Ошибок нет.
```

## 13. Итог

- [ ] Блокеров нет
- [x] Есть проблемы, но продукт можно показывать
- [ ] Есть блокер, нужен фикс до показа
- [ ] Проверка не завершена (укажите, что осталось)

**Что проверить повторно после фиксов:**

- Контур `dev_solo`: агент должен выдавать диффы кода, а не лекции.
- Редактор: вкладки (до 12), `F12`, форматирование Prettier, поиск/замена по проекту, мобильная правка.
- ZIP-выгрузка и «Записать в папку» (ASCII-имя архива, без `.env`/`.git`/`node_modules`).
- Предпросмотр: HTML с локальными CSS/JS, CSS-only, Python (Pyodide из CDN), нативные языки — ошибка.
- Граф кода: вкладка «Граф», кликабельные узлы, tools `get_dependency_graph` / `get_call_graph` / `get_impact_analysis`.
- SEARCH-блок больше 20 строк применяется, а не отклоняется; `create_file` с `overwrite: true`.
- Квоты: Free 300k / Standard 2M / Pro 8M / Team 30M в неделю; Standard 690 ₽, Pro 1990 ₽,
  Team 6990 ₽; докупка +2M за 299 ₽ — те же цифры показывает `/profile#plans`; скелет обновляется с
  дебаунсом 1.5 с.
- Тарифы в профиле (`#plans`), переключатель светлой/тёмной темы на лендинге (`/` и `/landing`),
  маршрут с кнопкой «Отметить прочитанным», каталог задач с поиском/фильтрами и XP, статусы сдач
  плашками, бот поддержки `/support` (FAQ без токенов, затем модель под общей квотой).

## 14. Автоматический прогон 22.12.2026

- **Гейт:** `npx tsc --noEmit` — зелёный; `npm run lint` — зелёный; `npm test` — 74 файла / 546 тестов;
  `npm run build` — зелёный (Next.js 16.5.1, 55 маршрутов).
- **Новые тесты:** `graph.test.ts` (граф импортов/вызовов, impact), `preview-entry.test.ts`
  (HTML/CSS/Python/native/bundle), `runtime.test.ts` (экранирование и инлайн), `zip-export.test.ts`
  (безопасный архив и ASCII-имя), `editor-core.test.ts` (вкладки/настройки/поиск), обновлён
  `diff.test.ts` (большой SEARCH-блок без лимита).
- **Расхождение, найденное гейтом:** тест `zipFileName` ожидал кириллицу, а комментарий — ASCII.
  Реализация переведена на транслитерацию (`Мой проект` → `moi-proekt.zip`), тест уточнён.

## 15. Что исправлено после отчёта

- **Причина:** общий кэш-префикс промпта был написан от лица наставника («не писать код за
  пользователя»). Второе system-сообщение контура не могло надёжно перебить этот запрет.
- **Промпт:** общий префикс стал нейтральным, роль и границы задаёт активный контур. В
  `dev_solo` добавлено явное правило «ты не наставник, готовая фича — это файлы
  и патчи».
- **Интерфейс:** в dev-контурах панель чата открывается на вкладке «Агент», а у «Наставника»
  есть пояснение, что он не пишет код.
- **Коммит с фиксом:** `7077b64` (промпт — `d714cc7`, интерфейс — `1e1ba81`).
- **Проверка:** `npx tsc --noEmit`, `npm run lint`, `npm test` (60 файлов / 444 теста) и
  `npm run build` прошли. Добавлены тесты на нейтральный префикс, правила dev-контуров и
  выбор вкладки.
- **Цена:** один раз инвалидируется кэш-префикс у всех контуров; дальше префикс снова стабилен.

## 16. Автоматический прогон 26.12.2026

- **Гейт:** `npx tsc --noEmit` — зелёный; `npm run lint` — зелёный; `npm test` — **96 файлов /
  714 тестов**; `npm run build` — зелёный (Next.js 16.5.1, 63 страницы, включая `/support` и
  `/api/support/chat`).
- **Новые тесты:** `apps/web/src/lib/support/__tests__/knowledge.test.ts` (10 тестов: совпадение FAQ по
  темам, быстрые вопросы, системный промпт с ценами каталога, разбор истории и лимиты),
  `progress.test.ts` (+1: стрик берётся у более свежего снимка, а не максимум).
- **Что изменилось с прошлого ручного прогона:** тарифы в аккаунте (`PlanPanel`), тема лендинга
  (`ThemeToggle`, переменные `--lp-*`), интерактивный маршрут (`CurriculumRoute`), каталог задач
  с поиском и XP (`TaskCatalog`, `TASK_XP`), статусы сдач и обновлённая страница класса, бот
  поддержки `/support`, README под мультитул и `story.md`.
- **Ручная проверка:** этот прогон автоматический; ручной чек-лист выше (снимок 13.12) остаётся
  историческим — перед релизом его нужно повторить по списку §13.

## 17. Автоматический прогон 26.12.2026 — тариф «Тестировщик»

- **Гейт:** `npx tsc --noEmit` — зелёный; `npm run lint` — зелёный; `npm test` — **97 файлов /
  722 теста**; `npm run build` — зелёный (Next.js 16.5.1).
- **Новые тесты:** `apps/web/src/lib/billing/__tests__/tester-token.test.ts` (3 теста: совпадение токена
  из списка через запятую без учёта регистра и пробелов, отказ чужому/частичному/пустому вводу,
  пустой список и отсутствие env), `plan.test.ts` (+2: `tester` из ключа и из БД, `canGenerateTasks`,
  подписи `planLabel`), `token-budget.test.ts` (+1 и проверка env: лимит тарифа `tester` считается
  по своему ведру), `license-logic.test.ts` (+2: `activateTesterToken` ставит план одним
  обновлением и отдаёт `not_found` без аккаунта).
- **Ручная проверка активации токена:** задать `CODESAGE_TESTER_TOKENS` в `.env.local` (или в
  Vercel), войти в аккаунт, открыть `/profile`, ввести токен в поле «Ключ вуза, школы или токен
  тестировщика» → «Активировать»: тариф в шапке профиля и `/home` становится «Тестировщик»,
  `/tasks` показывает генератор, в `/profile#plans` — строка про 30M токенов в неделю. Ключ вуза
  при этом продолжает работать как прежде.

## 18. Автоматический прогон 26.12.2026 — монорепо, пакет контента и чистка

- **Гейт** (локально в `apps/web`, turbo/pnpm в этой среде не установлены — см. README про
  `corepack enable pnpm`): `npm run check-types` — зелёный; `npm run lint` — зелёный; `npm test` —
  **97 файлов / 722 теста**; `npm run build` — зелёный (Next.js 16.5.1; `/app` и `/tasks/[id]` в
  списке маршрутов отсутствуют); `npm run check-types` в `packages/content` — зелёный;
  `npm run licenses:check` — **716** пакетов, 0 запрещённых лицензий.
- **Что изменилось:** репозиторий стал pnpm+турбо монорепо (`apps/web`, `packages/content`),
  корневой `package.json` — только turbo-скрипты; контент переехал в `@codesage/content`; удалены
  статический каталог задач и страница «Маршрут» (`/app` → редирект на `/home`); `/tasks` — генератор
  и список сохранённых задач; маршрут остался контентом для плана наставника.
- **Ручная проверка после выкладки:** `pnpm install` → `pnpm dev`; на Vercel выставить Root Directory
  `apps/web` и `CODESAGE_TESTER_TOKENS`; проверить редирект `/app` → `/home`, `/tasks` (генератор и
  сохранённые задачи) и что старые `/tasks/<id>` отдают 404.

## 19. Автоматический прогон 26.12.2026 — готовность к Vercel

- **Гейт** (`apps/web`): `npm run check-types` — зелёный; `npm run lint` — зелёный; `npm test` —
  **97 файлов / 722 теста**; `npm run build` — зелёный; `npm run check-types` в `packages/content` —
  зелёный.
- **Чистая сборка:** удалены `apps/web/public/wasm`, `apps/web/public/esbuild`,
  `apps/web/public/monaco` и `apps/web/.next` → `npm run build` заново разложил ассеты
  (`sync-wasm.js` теперь внутри `build`, а не в `prebuild`) и собрал приложение.
- **Трейсинг файлов в бандле:** `outputFileTracingRoot` — корень монорепо;
  `/api/agent/browser` — 9 грамматик `public/wasm` в `.nft.json`; каждый
  `/api/assignments/**` — 6 файлов `.runtime/esbuild-wasm` (`package.json`, `lib/main.js`,
  `bin/esbuild`, `wasm_exec_node.js`, `wasm_exec.js`, `esbuild.wasm`), итого 189 файлов трейса.
- **Копия esbuild-wasm самодостаточна:** отдельный скрипт загрузил
  `apps/web/.runtime/esbuild-wasm/lib/main.js` через `createRequire`, вызвал `initialize({})` и
  `transform()` — `OK "const x = 1;\nexport default x;\n"` (без обращения к `node_modules`).
- **Осталось руками:** `corepack enable pnpm` → `pnpm install` (создаст `pnpm-lock.yaml`) →
  `git rm package-lock.json` → коммит; в Vercel — Root Directory `apps/web`, Node 22.x, переменные
  окружения для Production и Preview; затем ручная проверка после выкладки (см. §18).

## 20. Автоматический прогон 27.12.2026 — правила проекта, лицензии организаций, CI

- **Гейт из корня (`turbo`):** `pnpm check-types` — зелёный (`@codesage/web` и `@codesage/content`);
  `pnpm lint` — зелёный; `pnpm test` — **99 файлов / 735 тестов**; `pnpm build` — зелёный;
  `pnpm --filter @codesage/web run licenses:check` — 0 запрещённых лицензий.
- **CI:** добавлен `.github/workflows/ci.yml` — тот же набор (`pnpm install --frozen-lockfile` →
  `check-types` → `lint` → `test` → `build` → `licenses:check`) на push в `main`, PR и
  `workflow_dispatch`. Первый же запуск вскрыл ошибку конфигурации: `pnpm/action-setup@v4`
  падал с «Multiple versions of pnpm specified» (`version: 10` в workflow против
  `packageManager: pnpm@10.0.0` в `package.json`) — ключ `version` убран (коммит `fix(ci)…`),
  версия берётся из `packageManager`. Ассеты для шагов сборки сеть не требует: `sync-wasm.js`
  копирует `public/wasm`, `public/esbuild`, `public/monaco` и `.runtime/esbuild-wasm` из
  `node_modules`.
- **Второй запуск CI:** `pnpm check-types` упал с `TS2304: Cannot find name 'LayoutProps'` в четырёх
  `app/**/layout.tsx`. Причина не в Next, а в порядке шагов: глобальные `LayoutProps`/`PageProps`
  генерируются в `.next/types/routes.d.ts` во время `next dev`/`next build`/`next typegen`, а
  `next-env.d.ts` вообще в `.gitignore` — на чистом клоне их нет. Локально ошибка не видна, потому
  что `.next/types` от прошлой сборки уже лежит. Исправлено: тип пропсов лейаутов инлайновый
  (`{ children }: { children: React.ReactNode }`), воспроизведено и проверено на `tsconfig` без
  `.next/types` (`tsc` — 0 ошибок), затем полный гейт: `check-types` 0, `lint` 0, **99 файлов /
  735 тестов**, `next build` зелёный.
- **Новые тесты:** `lib/billing/__tests__/institution.test.ts` (смета по видам организаций, скидки
  за объём, активность лицензии), `lib/core/agent/__tests__/project-rules.test.ts` (отбор файлов
  корня воркспейса, лимиты, вставка третьим system-сообщением без правки `cachePrefix`), обновлён
  `support/knowledge.test.ts` (тема организаций).
- **Что изменилось:** лендинг переехал в `apps/web/src/landing/`; knip-чистка руками; в режиме
  задания квота не списывается (`assignmentId` в `/api/mentor/chat`); лицензии организаций
  (`org_licenses.kind`, `403 license_required` при создании класса); правила проекта в
  динамическом контексте агента; каркас десктопа `apps/desktop/` (Tauri 2, не собирался).
- **Осталось руками:** `pnpm --filter @codesage/web run db:push` (колонка `org_licenses.kind`),
  выпуск ключа преподавателя (`keys:generate "Имя" 1 pro teacher`) и проверка создания класса с
  ним: `/profile` → активация → `/classes` → «Создать класс».

## 21. Автоматический прогон 27.12.2026 — папка целиком, право на классы, отчёт наставника, typegen

- **Гейт из корня (`turbo`):** `pnpm check-types` — зелёный (2/2); `pnpm lint` — зелёный;
  `pnpm test` — **100 файлов / 747 тестов**; `pnpm build` — зелёный.
- **`next typegen` вместо инлайна:** `check-types` в `apps/web/package.json` теперь
  `next typegen && tsc --noEmit`; лейауты вернулись к `LayoutProps<"/">`. Проверено на чистом
  `.next/types`: каталог удалён, `pnpm run check-types` — типы сгенерированы, `tsc` без ошибок.
- **Импорт папки целиком:** `lib/core/paths.ts` разделён на `isIgnoredPath` (зависимости, сборки,
  тулчейны, сгенерированные ассеты `public/monaco|wasm|esbuild`) и `isAnalysisExcludedPath` (плюс
  тесты, `.d.ts`, `.min.*` — только для скелета); `pipeline.ts` зовёт второй. `MAX_FOLDER_FILES` и
  `MAX_FILES` подняты до 600, `persistence.ts` использует тот же список `IGNORED_SEGMENTS`.
  Тесты: `paths.test.ts` (новые группы путей и `isGeneratedAssetPath`), `folder-access.test.ts`
  (тулчейны и ассеты пропускаются, `src/__tests__` читается), `persistence.test.ts`,
  `project-files.test.ts` (`.env`, `node_modules`, `.turbo`, `public/monaco` — пропущены;
  `App.test.tsx` — в песочнице).
- **Классы:** `canCreateClasses(plan, hasActiveLicense)` в `lib/billing/institution.ts` — активная
  лицензия организации **или** тариф «Тестировщик»/безлимит; `createClass` принимает `user`
  (`SessionUser`), `app/api/classes/route.ts` передаёт его целиком. Тесты:
  `institution.test.ts` — матрица тарифов.
- **Отчёт преподавателю:** `useMentorChat` собирает ответ, usage и `attempt` из SSE и пишет ход
  через `appendMentorTurn` (`report.mentor`), `ProjectSessionView` кладёт его в отчёт сдачи,
  `parseSubmissionReport` нормализует `mentor`, `SubmissionReport` подписывает секции наставником
  (план показывается только если он есть, пустые «План агента»/«Шаги инструментов» скрыты). Новый
  тест `lib/client/__tests__/agent-report.test.ts` и кейс `mentor` в `test-results.test.ts`.
- **Десктоп (проверка, без сборки):** `apps/desktop/src-tauri/src/main.rs` — Tauri-окно плюс
  сайдкар `next start`; команд Tauri, терминала, `git` и локального гейта нет, поэтому сегодня это
  веб-приложение в WebView, а не «реальный десктоп» (записано в `apps/desktop/README.md`).
- **Проверка «папка целиком» на самом репозитории:** обход всех файлов CodeSage по правилам
  `paths.ts` (без `node_modules`, `.git`, `.next`, `.turbo`, `.runtime`, `target`, `coverage`,
  `vendor`, `public/monaco|wasm|esbuild`) даёт **490 текстовых файлов**, ни одного больше 400 КБ
  (в среднем ~6 КБ, ~3 МБ всего) — в лимит 600 файлов и 4 МБ импорт укладывается целиком.

## 22. Автоматический прогон 27.12.2026 — ключи как продукт: лицензия → класс → ключи учеников

- **Гейт:** `check-types` — зелёный; `lint` — зелёный; `test` — **101 файл / 756 тестов**;
  `build` — зелёный (прогон ниже).
- **Три вида кодов в одном поле профиля** (`POST /api/billing/activate`): токен тестировщика
  (`CODESAGE_TESTER_TOKENS`), ключ лицензии по префиксу `CODESAGE-LIC-` (`activateLicenseClaim`),
  иначе личный ключ `activation_keys` (`activateLicenseKey`). Новый модуль
  `lib/billing/key-code.ts`: `generateKeyCode` (`CODESAGE-XXXX-XXXX`), `generateLicenseCode`
  (`CODESAGE-LIC-XXXX-XXXX-XXXX`), алфавит без `0/O/1/I`, `normalizeActivationCode`,
  `isLicenseCode`; тесты — `lib/billing/__tests__/key-code.test.ts` (7 кейсов).
- **Купил → появилось право:** `scripts/licenses-issue.ts` (`pnpm --filter @codesage/web run
  licenses:issue <kind> <seats> [plan] [months]`) кладёт ключ в `license_keys`;
  `activateLicenseClaim` атомарно забирает ключ условным `UPDATE`, создаёт организацию и
  `org_licenses` с `owner_user_id`, поднимает `users.plan` по `budgetPlanFromLicense`. Право вести
  классы теперь = владение активной лицензией (`hasClassLicense` → `org_licenses.ownerUserId`) или
  «Тестировщик»/безлимит; личный ключ ученика прав **не даёт** (раньше давал любой активированный
  ключ — это исправлено).
- **Внутри класса — личные ключи учеников:** `/classes/[id]/keys` (`GET`/`POST`) +
  `listClassKeys`/`createClassKey`, `lib/server/licenses.ts` (места = `totalSeats −` выданные
  ключи, `409 no_seats`), `validateKeyLabel` (`lib/classes/logic.ts`, имя обязательно, тесты в
  `logic.test.ts`), `lib/client/class-keys.ts`, компонент `ClassKeys` и вкладка «Ключи» в
  `ClassTabs`. Активация ключа дописывает `class_members` (`student`) — ученик попадает в класс
  без кода приглашения; в ответе `className`.
- **UI:** профиль получил блок «Лицензия преподавателя» (`GET /api/billing/license`, только
  профиль — `/api/auth/me` остался дешёвым), текст блока активации описывает три вида кодов,
  `PlanPanel` объясняет путь «оплата → ключ лицензии → классы → ключи учеников».
- **Схема:** `org_licenses.owner_user_id`, `activation_keys.class_id/label`, таблица `license_keys`
  + relations. Нужен `pnpm --filter @codesage/web run db:push`.
- **Руками:** `db:push`; `licenses:issue teacher 1 pro 12`; ввод ключа в `/profile` (право создавать
  классы появилось); `/classes` → класс → «Ключи» → ключ «Иванов Илья»; вход вторым аккаунтом,
  ввод ключа → тариф и класс.

## 23. Автоматический прогон 27.12.2026 — GitHub push/pull, шаблоны ботов/APK, свобода «Тестировщика»

- **Гейт:** `check-types` — зелёный; `lint` — зелёный; `test` — **103 файла / 784 теста**;
  `build` — зелёный.
- **GitHub-мост** (`lib/server/github.ts`, `lib/github/repo.ts`, `lib/client/github.ts`,
  `components/project/GithubPanel.tsx`, `app/api/github/{connection,push,pull}/route.ts`): PAT
  хранится в KV (`codesage:github:<userId>`), наружу — только логин; push идёт через Git Data API
  (blob → tree без `base_tree` → commit → ref, `force: false`), pull — только текст форматов
  воркспейса (`.env`, `node_modules`, сборки и бинарь отбрасываются); лимиты 400 файлов / 1,5 МБ;
  `GITHUB_RATE_LIMIT` (20 в минуту). Панель — на вкладке «Изменения» рядом с `HistoryPanel`.
- **Проверка «токена нет в бандле»:** grep по `apps/web/.next/static/**/*.js` на `api.github.com`
  и `codesage:github:` — 0 совпадений.
- **Тесты:** `lib/github/__tests__/repo.test.ts` (11 кейсов: `parseRepoRef`, `normalizeBranch`,
  `isPushablePath`, `isValidGithubToken`, лимиты, `sanitizePushFiles`) и
  `lib/server/__tests__/github.test.ts` (10 кейсов на подменённом `fetch`: подключение и статус,
  отказ 401, `not_connected`, новый коммит со снимком, конфликт 422, лимиты до сети, плохие
  repo/branch, pull с base64 и бинарём, отсутствующая ветка).
- **Шаблоны** (`project-templates-apps.ts` + `project-template-styles.ts`): «Пустой»,
  «ТГ-бот: чат» (grammY, `node --test`, CI), «ТГ-бот: мини-приложение» (Telegram SDK, Pages),
  «APK (Android)» (Capacitor, Gradle, artifact). Сгенерированные JS проверены `node --check`,
  тесты бота прогнаны `node --test` (3/3), `${{ … }}` в `pages.yml` остался текстом YAML.
  В `project-templates.test.ts` добавлено 5 кейсов.
- **«Тестировщик» без лицензии:** `ensureOwnedLicense` + `freeLicenseTemplate`
  (`FREE_LICENSE_SEATS = 1000`, `FREE_LICENSE_MONTHS = 120`, `FREE_LICENSE_PLAN = "pro"`);
  `listClassKeys`/`createClassKey` берут лицензию через `ensureOwnedLicense`; 3 кейса в
  `institution.test.ts`.
- **Рабочая БД и смоук:** `pnpm --filter @codesage/web run db:push` — применилось только
  выравнивание PK `class_members` (`license_keys`, `org_licenses.owner_user_id`,
  `activation_keys.class_id/label` уже были). Локальный смоук против той же БД:
  `activateLicenseClaim` (pro, 3 места) → `users.plan = pro`, `activateLicenseKey` →
  `seatsLeft = 2`; тестовые записи удалены.
- **Руками (осталось на пользователе):** вставить PAT в панели «GitHub» и сделать push в тестовый
  репозиторий; проверить сборку APK во вкладке Actions; повторно ввести ключ
  `CODESAGE-LIC-Y6KY-FE4U-CYYZ` на проде после деплоя `85334c6`.

## 24. Автоматический прогон 27.12.2026 — GitHub OAuth, репозиторий, Pages, артефакт в чате

- **Гейт:** `check-types` — зелёный; `lint` — зелёный; `test` — **104 файла / 811 тестов**;
  `build` — зелёный; grep по `apps/web/.next/static/**/*.js` на `api.github.com`,
  `codesage:github:` и `GITHUB_OAUTH_CLIENT_SECRET` — 0 совпадений (единственное `ghp_…` — это
  подсказка в поле ввода токена).
- **OAuth** (`lib/server/github-oauth.ts`, `app/api/github/oauth/{start,callback}/route.ts`):
  `state` в HttpOnly-cookie, обмен кода на токен (`repo workflow`), токен уходит в то же KV
  (`connectGithub(..., { source: "oauth", scopes })`). В статусе подключения появились `oauth`
  (настроен ли OAuth App) и `auth` (`pat`/`oauth`). Неудачный вход оставляет cookie с текстом
  ошибки — панель показывает его один раз.
- **Роуты публикации:** `GET/POST /api/github/repos`, `POST /api/github/pages`,
  `GET /api/github/runs`, `GET /api/github/artifact` (стрим zip, `Content-Disposition`).
  Все под `GITHUB_RATE_LIMIT` (20/мин) и сессией; POST — ещё и `isSameOrigin`.
- **Push:** пустой репозиторий (`409 Git Repository is empty`) трактуется как «ветки ещё нет»;
  `.github/workflows/*.yml` без scope `workflow` (`x-oauth-scopes`) отклоняются до запросов с кодом
  `workflow_scope`, тот же код даёт отказ GitHub с «workflow» в `message`.
- **Инструменты агента:** `github_create_repo`, `github_push`, `github_enable_pages`,
  `github_check_build` — только `dev_solo`, исполняются клиентом через `lib/client/github.ts`;
  публикация спрашивает подтверждение всегда (`PUBLISH_TOOLS`), `github_check_build` — read-only.
- **Тесты:** `lib/server/__tests__/github-oauth.test.ts` (10), `github.test.ts` +11,
  `repo.test.ts` +3, `profiles.test.ts` +2, `agent-settings.test.ts` +1; мок `fetch` в
  `github.test.ts` теперь отдаёт настоящий `Response` (заголовок `x-oauth-scopes` и тело архива).
- **Руками (осталось на пользователе):** зарегистрировать GitHub OAuth App с redirect URI
  `<домен>/api/github/oauth/callback` и задать `GITHUB_OAUTH_CLIENT_ID/SECRET`; на проде проверить:
  вход кнопкой → «Создать» репозиторий → Push → «Включить Pages» (шаблон мини-приложения) →
  «Проверить сборку» → ссылка на `app-debug-apk` скачивается zip-ом и открывается в чате.

## 25. Автоматический прогон 28.12.2026 — чтение страницами и новый файл одним вызовом

- **Гейт:** `check-types` — зелёный (`next typegen` + `tsc --noEmit`); `lint` — зелёный;
  `test` — **108 файлов / 864 теста**; `build` — зелёный.
- **Триггер правок:** `read_file`/`cat` отдавали файл целиком, а `ContextPolicy.maxChars = 8 000`
  молча резал результат с `…` — модель считала, что видит весь файл, и повторяла `cat`
  («покажи строки 40000–41000» у файла в 300 строк).
- **Новый файл:** `create_file` без `overwrite` не ограничен по размеру; `MAX_FILE_CHUNK_CHARS`
  (10 000) остался только у `append_file` и `create_file` с `overwrite: true`.
- **Страницы:** новый `lib/ide/file-page.ts` (`FILE_PAGE_CHARS = 6 000`) — `takeFilePage`,
  `filePageNote`, `isWholeFile`, `countTextLines`; `read_file` принимает `offset`/`limit`.
- **Подписи среза:** `cat` пишет «вывод cat обрезан: показано M из N… Не повторяй cat — read_file
  с offset», `trimMessage` в `history.ts` — «обрезано: показано M из N символов».
- **Повторный `cat`:** `catTarget` в `shell.ts`, `catPaths`/`repeatedCatText` в `tool-runner.ts`,
  `forgetCatPath` чистит обе формы пути, `loopRecoveryMessage('tool_call_loop')` подсказывает
  `read_file` с offset / `search_code`; read-only команды терминала больше не чистят `readPaths`.
- **Ключ чтения:** `readKey(path, offset)` = `путь#offset` в `tool-runner.ts` и `dedupeFileReads`.
- **Тесты:** `file-page` — через `shell.test.ts`, `executor.test.ts`, `terminal.test.ts`; лимиты
  `create_file` — `tool-args.test.ts`; подпись обрезки и ключи по offset — `history.test.ts`;
  повтор `cat` — `tool-runner.test.ts` и `runner.test.ts`; описания — `profiles.test.ts`.
- **Документы:** `README.md`, `AGENTS.md`, `HARDCODE.md`, `function.md`, `REFACTORING.md`,
  `story.md`; новый `FILES.md` — карта всех файлов репозитория.
- **Десктоп:** эксперимент «Next standalone + Node-сайдкар» откатан и вынесен в ветку
  `wip/desktop-next-sidecar`; `main` вернулся к каркасу `apps/desktop` до выбора архитектуры.

## 26. Ручная проверка 28.12.2026 — push в GitHub: `PATCH /git/refs`, а не `/git/ref`

- **Гейт:** `check-types` — зелёный; `lint` — зелёный; `test` — **108 файлов / 865 тестов**
  (+1 тест в `lib/server/__tests__/github.test.ts`).
- **Что сломалось на ручной проверке.** Агент/панель создавали репозиторий, но следующий шаг —
  push — отвечал «Репозиторий не найден или недоступен токену (обновление ветки). Проверьте
  owner/repo и права PAT.» Это ровно тот сценарий из §24 («Создать» → Push), который до прода
  не проверяли.
- **Причина:** `pushToGithub` обновлял ветку `PATCH`-ом по `/repos/{o}/{r}/git/ref/heads/{branch}`
  — это адрес **чтения** ссылки. Обновление в Git Data API живёт на множественном числе:
  `PATCH /repos/{owner}/{repo}/git/refs/{ref}`. На `PATCH /git/ref/…` GitHub отвечает
  `404 Not Found` (сверено на публичном репозитории: `PATCH /git/ref/…` → 404,
  `PATCH /git/refs/…` → 401, маршрут существует), а `fail()` показывал 404 как «репозиторий не
  найден» — сообщение уводило в токен и права. Blob-ы, дерево и коммит при этом создавались:
  падал последний шаг, поэтому ошибка выглядела как «репозиторий недоступен».
- **Исправление:** `refGetPath` (`/git/ref/heads/…`) — только для `GET`, `refUpdatePath`
  (`/git/refs/heads/…`) — для `PATCH`; в коде комментарий, что пути нельзя объединять обратно.
  Роуты и клиент не менялись: `POST /api/github/push` уже отдаёт текст ошибки и код.
- **Тесты:** новый «существующую ветку обновляет быстрой перемоткой по `/git/refs`» (URL `PATCH`,
  `parents`, `created: false`); тест на конфликт отвечает 422 только по `/git/refs/heads/main`,
  поэтому возврат к старому адресу валит его с `not_found`.
- **Руками осталось:** push в новый репозиторий → второй push поверх (быстрая перемотка) →
  «Включить Pages» → «Проверить сборку» → скачивание `app-debug-apk`.

## 27. Автоматический прогон 29.12.2026 — память хода, чтение по строкам, живой план

- **Гейт:** `check-types` — зелёный (`next typegen` + `tsc --noEmit`); `lint` — зелёный;
  `test` — **109 файлов / 894 теста**; `build` — зелёный.
- **Память между запросами.** `useAgentChat` клал в короткую память только «вопрос + итоговый
  текст», поэтому следующий запрос не видел вызванных инструментов и их результатов (файлы,
  которые агент сам создал, приходилось читать заново), хотя в KV ход лежал целиком.
  Теперь `runAgent` отдаёт `produced` (assistant(`tool_calls`) + результаты + ответы модели),
  а `appendHistoryTurn` дописывает его и режет хвост до `MAX_HISTORY_MESSAGES` без ведущих
  `tool`-сообщений и вызовов без результатов.
- **`read_file` по строкам и по смыслу.** `start`/`end` (номера строк, срез ограничен
  `FILE_PAGE_CHARS` и подписан «показаны строки M–N из K; продолжение — start: N+1»),
  `outline: true` (оглавление объявлений), `symbol: "имя"` (объявление целиком). Новый
  `lib/ide/file-outline.ts` — построчный разбор JS/TS, Python, Rust, Go без tree-sitter;
  границы блока по скобкам или по отступу (Python).
- **Ключи чтения.** `readPageKey` (`offset`, `L10-40`, `outline`, `symbol:x`) в `file-page.ts`;
  `readKey` реэкспортирован из `tool-runner.ts`; `dedupeFileReads` (`toolArgsFor`) использует
  тот же ключ, поэтому разные фрагменты одного файла не схлопываются.
- **`search_code`:** `context` 0–3 (`SEARCH_CONTEXT_LINES`), совпавшие строки помечены `»`.
- **Канвас плана:** событие `plan_step_done` (`core/agent/plan-events.ts`) уходит в `onTool`
  сразу по завершении шага автономного прогона; `useAgentChat` зовёт `advanceAgentPlan` по
  `event.args.stepId`, поэтому этапы отмечаются на ходу, а не после прогона.
- **Шаблон мини-приложения:** `actions/configure-pages@v5` с `with: enablement: true` — Pages
  включается сам, иначе «Get Pages site failed» (404) до публикации.
- **`createGithubRepo`:** на 422 текст подсказывает `github_push` с `repo: <логин>/<имя>` или
  другое имя `<имя>-2`.
- **Промпт (отдельный коммит):** правило про большой файл прямо велит брать `start/end`,
  `symbol` или `outline`; второй system-месседж контура — кэш-префикс меняется.
- **Тесты:** новый `lib/ide/__tests__/file-page.test.ts` (16: срезы по строкам, `readPageKey`,
  оглавление, `readSymbolFragment`), `search.test.ts` +2 (контекст и его лимит),
  `executor.test.ts` +4 (`start/end`, `outline`, `symbol`, неизвестный символ),
  `history.test.ts` +4 (`appendHistoryTurn`, разные срезы по строкам),
  `runner.test.ts` +2 (`produced` и событие `plan_step_done`).
- **Документы:** `story.md`, `AGENTS.md`, `FILES.md`, `README.md`, `function.md`.

## 28. Автоматический прогон 29.12.2026 — петли останавливаются, публикация первым шагом, `@login` в контексте

- **Гейт:** `check-types` — зелёный (`next typegen` + `tsc --noEmit`); `lint` — зелёный;
  `test` — **111 файлов / 911 тестов**; `build` — зелёный.
- **`loop_detected` не останавливал шаг.** Три причины: зацикленный раунд с `tool_calls`
  детектор игнорировал; `file_read_ceiling` и повтор прочитанного фрагмента отвечали текстом,
  но не помечались `loopBlocked`, поэтому счётчик recovery не рос; повтор `read_file`
  возвращал заметку бесконечно. Теперь `loop_detected` разбирается всегда (вызовы
  зацикленного раунда не исполняются; `/api/agent/chat` не сохраняет и не отдаёт их),
  повтор фрагмента сверх `MAX_REPEAT_READ_ROUNDS = 2` и потолок чтений — `loopBlocked`,
  повтор `cat` — `callFailed` (не действие). Счётчики петель переехали в `StepState`
  (`observeReasoning`, `recordToolSignature`, `recordLoopRecovery`, `recordRepeatRead`) и
  обнуляются на продуктивном действии.
- **Публикация первым шагом.** `PLAN_SYSTEM_PROMPT` для бота/мини-приложения/сайта ставит
  первым этапом `github_create_repo → github_push → github_enable_pages → github_check_build`;
  правило `buildSystemInstruction` добавляет «404 на адресе страницы — включи Pages сам».
  Промпт — отдельный коммит (второй system-месседж `dev_solo`).
- **`@login` в динамическом контексте.** Новый `core/agent/github-context.ts`
  (`GITHUB_CONTEXT_PREFIX`, `formatGithubContextBlock`, `injectGithubContext`) вставляет блок
  `[GITHUB]` после ведущих system-сообщений: логин из KV (`getGithubStatus`) и привязка
  проекта из `github_links` (новый `findGithubLink`). Кэш-префикс и инструкция контура целы.
- **Распил.** `lib/client/agent-turn.ts` — чистые части хода (`toPlanStepContext`,
  `currentPlanStepContext`, `remainingPlanSteps`, `proposedPatches`, `finalAgentText`,
  `toolEventDetail`); `hooks/use-assignment-submission.ts` — сдача задания;
  `components/project/SessionBanners.tsx` — баннеры воркспейса. Убраны мёртвые экспорты
  (`PatchEntry`, `UseAgentChatOptions`, `currentPlanStep`).
- **Тесты:** `step-state.test.ts` +3 (застой/повтор reason, отпечаток вызовов, лимиты
  recovery и повтора чтения), `tool-runner.test.ts` +2 (повтор фрагмента → петля, потолок
  чтений → `loopBlocked`), `runner.test.ts` +2 (бесконечное повторное чтение →
  `incompleteStep`; `loop_detected` с `tool_calls` не исполняет вызов), новый
  `github-context.test.ts` (4), новый `lib/client/__tests__/agent-turn.test.ts` (5),
  `plan-generator.test.ts` +1, `profiles.test.ts` +2 проверки порядка публикации. Три
  «долгих» теста раньше читали один и тот же файл по кругу — теперь разные файлы.
- **Документы:** `story.md`, `FILES.md`, `HARDCODE.md` (`MAX_REPEAT_READ_ROUNDS`), `AGENTS.md`,
  `README.md`, `function.md`.

## 29. Автоматический прогон 29.12.2026 — кэш предпросмотра, новые пункты плана, «шаг выполнен» по факту

- **Гейт:** `check-types` — зелёный (`next typegen` + `tsc --noEmit`); `lint` — зелёный;
  `test` — **114 файлов / 943 теста**; `build` — зелёный.
- **Предпросмотр пересобирался на каждый вызов.** `CodeSageEngine.getPreviewHtml` заново
  читал файлы, запускал esbuild-wasm и собирал HTML даже без правок. Теперь отпечаток файлов
  считается `previewCacheKey` (`lib/ide/preview-cache.ts`), готовая страница живёт в LRU-кэше
  `PreviewCache` (`PREVIEW_CACHE_LIMIT = 6`); для бандла в отпечаток идут только
  `bundleSources`, поэтому правка README сборку не сбрасывает. Скорость рендера: React и
  react-dom отдаются с закреплённой версией (`lib/ide/preview-cdn.ts`,
  `PREVIEW_REACT_VERSION = 18.3.1`) — без редиректа esm.sh браузер кэширует модули сам, —
  а `createPreviewHtml` добавляет `preconnect`/`modulepreload`, только если бандл ссылается
  на CDN.
- **Новое сообщение не давало нового пункта плана.** `/api/agent/plan` (`ensure`) всегда
  возвращал сохранённый план, поэтому закрытый план (N из N) оставался мёртвым. Теперь при
  исчерпанном плане (`isPlanExhausted`) и другой задаче (`samePlanTask`) `ensure` генерирует
  план новой задачи и дописывает её этапы (`repository.appendGenerated`: нумерация
  продолжается, `goal` — новая задача); тот же текст задачи модель не вызывает.
- **«Шаг выполнен» без действия.** Новый чистый `core/agent/step-requirements.ts`
  (`requiredToolsForStep`, `missingStepTools`, `stepNeedsProductiveWork`) сверяет инструменты,
  названные в шаге, с `StepState.succeededTools` (успешный вызов пишет `tool-runner.ts`):
  невызванное действие даёт `buildMissingToolsReminder`, затем `incompleteStep` и
  `missingToolsErrorMessage`. `completeText` не закрывает шаг при невызванном инструменте и
  после ошибки инструмента. Публикация в GitHub и `git_init` — продуктивное действие
  (`recordProductiveAction`), но `mutationCount` не двигают. `github_set_secret` и
  `browser_snapshot` обязательными не считаются: секрет может дать только пользователь.
- **Обрыв SSE считался ответом.** Поток без финального `done` теперь помечается `interrupted`
  в `request.ts`; раннер один раз (`MAX_STREAM_INTERRUPTS = 1`) просит проверить сделанное
  (`stream_interrupted`), второй обрыв — `incompleteStep`.
- **Промпт перекашивало в визуал.** Первая строка `VISUAL_DESIGN_GUIDE` — условие «дизайн
  ТОЛЬКО для визуальных задач»; в `buildSystemInstruction` добавлены правило «Ты инженер
  проекта, а не генератор страниц» и `create_file`-правило про места файлов;
  `PLAN_SYSTEM_PROMPT` запрещает дизайн-шаги для не визуальных результатов. Промпт —
  отдельный коммит (второй system-месседж `dev_solo`).
- **Тесты:** новые `preview-cache.test.ts` (6), `engine-preview.test.ts` (3),
  `step-requirements.test.ts` (8); `runtime.test.ts` +1 (подсказки CDN), `repository.test.ts`
  +2 (`appendGenerated`), `global-plan.test.ts` +2 (`samePlanTask`), `step-state.test.ts` +3
  (`succeededTools`, публикация продуктивна, обрыв потока), `runner.test.ts` +5 (шаг
  публикации без `github_push`, шаг с настоящими `github_*`, `create_file` разговором, обрыв
  потока и второй обрыв), `design-guide.test.ts` +2 (условие визуала и бэкенд в промпте).
- **Документы:** `AGENTS.md`, `FILES.md`, `HARDCODE.md` (`PREVIEW_CACHE_LIMIT`,
  `PREVIEW_REACT_VERSION`, `MAX_STREAM_INTERRUPTS`, `REQUIRED_STEP_TOOLS`), `story.md`.
