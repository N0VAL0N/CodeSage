# CodeSage Desktop — каркас

Десктопная оболочка нужна для одного: дать агенту **полный доступ** к репозиторию —
файлы, git, терминал и настоящий гейт (`tsc`, `vitest`, `next build`), которого нет
в браузерной песочнице (там только `esbuild-wasm`).

Состояние: **каркас**. Tauri-приложение описано и лежит в `src-tauri/`, но здесь
ни разу не собиралось: нужен Rust-тулчейн и иконки. Веб-приложение и CI от этой
папки не зависят — `pnpm build` в корне её не трогает.

## Что уже есть

| Файл | Зачем |
|---|---|
| `src-tauri/tauri.conf.json` | dev → `http://localhost:3000` (`pnpm dev`), prod → локальный сервер из `apps/web/.next` |
| `src-tauri/src/main.rs` | окно Tauri + запуск Node-сайдкара (тот, что качает `apps/web/scripts/download-node-mirror.js`) |
| `src-tauri/Cargo.toml` | `tauri = 2`, сборка без плагинов: доступ к ФС уже есть у самой веб-части через FSA |
| `src-tauri/capabilities/default.json` | окно + shell для сайдкара |

## Как собрать (когда дойдёт очередь)

```powershell
# 1. Node для сайдкара (кладёт архив в apps/web/desktop-binaries/)
node apps/web/scripts/download-node-mirror.js

# 2. Иконки (без них tauri build откажется собирать бандл)
cd apps/desktop/src-tauri
cargo tauri icon ..\..\web\public\favicon.ico   # или свой png 1024×1024

# 3. Dev-режим: сначала `pnpm dev` в корне, затем
cargo tauri dev

# 4. Прод-сборка
pnpm --filter @codesage/web run build
cargo tauri build
```

## Чего ещё нет (честный список)

- `cargo tauri` не запускался: конфиг написан по документации Tauri 2 и не проверен сборкой.
- Сайдкар `next start` описан в `main.rs` как `Command`, но путь к Node и `.next`
  зависит от платформы и способа упаковки (`bundle.resources`) — это первая задача
  при реальной сборке.
- Локальный гейт (кнопка «Проверить» → `tsc`/`vitest` на диске) пока не реализован:
  API-роут для него появится здесь же, когда сайдкар заработает. В браузере его
  сознательно нет — произвольный запуск shell из веба недопустим.
- Автообновление и подпись сборок — не сделаны.

## Почему не Electron

Tauri даёт тот же WebView-контейнер при меньшем размере бандла и без Node внутри
самого приложения: Node нужен только как сайдкар для сборки/тестов. Лицензии
Rust-крейтов (MIT/Apache-2.0) не попадают в `licenses:check`, который обходит
`node_modules`; при добавлении npm-пакетов (например `@tauri-apps/cli`) проверяй
их так же, как остальные зависимости.
