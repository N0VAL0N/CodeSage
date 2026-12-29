import type { ProjectFile } from "@/lib/client/project-files";

import { STARTER_STYLES } from "./project-template-styles";

/**
 * Шаблоны «под ключ»: пустой проект, Telegram-бот, Mini App и Android-обёртка.
 *
 * Лежат отдельным модулем от `project-templates.ts`: там остались «свои»
 * шаблоны, здесь — то, что собирается и доставляется чужими тулчейнами. Общее
 * правило одно: шаблон — это обычные исходники, они проходят тот же
 * `/api/project/analyze` и маскер, отдельного API «создать проект» нет.
 *
 * Сборочные пайплайны (`.github/workflows/*.yml`) — не декорация: браузер не
 * собирает APK и не деплоит статику, поэтому настоящая сборка живёт в GitHub
 * Actions. Push в репозиторий делает панель «GitHub» (блок 19): PAT хранится на
 * сервере, файлы уходят одним коммитом.
 */

/** Имя npm-пакета в шаблоне: латиница, дефисы; отображаемое имя — в README. */
const BOT_PACKAGE = "codesage-bot-chat";
const MINIAPP_PACKAGE = "codesage-miniapp";
const APK_PACKAGE = "codesage-apk";

const CAPACITOR_VERSION = "^6.1.0";
const GRAMMY_VERSION = "^1.30.0";

/**
 * Пустой проект: только README.
 *
 * Кода нет — значит и анализу нечего разбирать: `/api/project/analyze` отвечает
 * успехом с пустым скелетом, а первый файл появляется из чата или проводника.
 */
export function emptyTemplate(name: string): ProjectFile[] {
  return [
    {
      path: "README.md",
      content: `# ${name}

Пустой проект CodeSage: исходников пока нет.

- Попросите агента создать первый файл — он появится в дереве и станет точкой отката.
- Или добавьте файл вручную в проводнике.
- Нужен готовый каркас — выберите шаблон «ТГ-бот: чат», «ТГ-бот: мини-приложение» или «APK (Android)».
`,
    },
  ];
}

/** Telegram-бот на Node.js + grammY: отвечает на сообщения, логика вынесена в чистую функцию. */
export function tgBotChatTemplate(name: string): ProjectFile[] {
  // Имя проекта попадает в строки кода: JSON.stringify экранирует кавычки.
  const startReply = JSON.stringify(`Привет! Это бот «${name}». Напиши сообщение — отвечу.`);
  const startedLog = JSON.stringify(`Бот «${name}» запущен: напишите ему в Telegram.`);

  const pkg = JSON.stringify(
    {
      name: BOT_PACKAGE,
      private: true,
      type: "module",
      scripts: { start: "node src/bot.js", test: "node --test" },
      dependencies: { grammy: GRAMMY_VERSION },
      engines: { node: ">=20" },
    },
    null,
    2,
  );

  return [
    {
      path: "package.json",
      content: `${pkg}\n`,
    },
    {
      path: "src/reply.js",
      content: `/**
 * Ответ бота на входящее сообщение.
 *
 * Чистая функция без сети и Telegram: её проверяют тесты, а заменить эхо на
 * вызов модели или базы знаний можно в одном месте — в \`buildReply\`.
 */
export function buildReply(text) {
  const question = String(text ?? "").trim();

  if (question.length === 0) return "Напиши вопрос — отвечу.";
  if (/^\\/start\\b/i.test(question)) return ${startReply};
  if (/^\\/help\\b/i.test(question)) return "Команды: /start — приветствие, /help — эта справка.";

  return "Ты написал: " + question;
}
`,
    },
    {
      path: "src/bot.js",
      content: `import { Bot } from "grammy";

import { buildReply } from "./reply.js";

const token = process.env.BOT_TOKEN;

if (!token) {
  console.error("Нет переменной BOT_TOKEN: возьмите токен у @BotFather и задайте его в окружении.");
  process.exit(1);
}

const bot = new Bot(token);

bot.on("message:text", async (ctx) => {
  await ctx.reply(buildReply(ctx.message.text));
});

// Ошибка одного апдейта не должна ронять процесс: пишем в лог и продолжаем.
bot.catch((error) => {
  console.error("Ошибка бота:", error);
});

bot.start();
console.log(${startedLog});
`,
    },
    {
      path: "test/reply.test.js",
      content: `import assert from "node:assert/strict";
import test from "node:test";

import { buildReply } from "../src/reply.js";

test("/start отвечает приветствием", () => {
  assert.match(buildReply("/start"), /Привет/);
});

test("пустое сообщение не роняет бота", () => {
  assert.equal(buildReply("   "), "Напиши вопрос — отвечу.");
});

test("обычный текст возвращается эхом", () => {
  assert.equal(buildReply("привет"), "Ты написал: привет");
});
`,
    },
    {
      path: ".github/workflows/ci.yml",
      content: `name: CI

on:
  push:
    branches: [main]
  pull_request:
  workflow_dispatch:

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm install
      - run: npm test
`,
    },
    {
      path: ".github/workflows/bot.yml",
      content: `name: Run Telegram Bot

on:
  schedule:
    # Каждые 5 минут: минимальный шаг расписания в GitHub Actions.
    - cron: "0 */5 * * *"
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  # Два одновременных long polling дают у Telegram ошибку Conflict: держим один запуск.
  group: telegram-bot
  cancel-in-progress: false

jobs:
  bot:
    runs-on: ubuntu-latest
    timeout-minutes: 350
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm install
      - name: Запуск бота
        run: node src/bot.js
        env:
          BOT_TOKEN: \${{ secrets.BOT_TOKEN }}
`,
    },
    {
      path: "README.md",
      content: `# ${name}

Telegram-бот на Node.js и [grammY](https://grammy.dev): отвечает на сообщения, логика ответа — в \`src/reply.js\`.

## Запуск

1. Создайте бота у @BotFather и скопируйте токен.
2. Задайте переменную окружения \`BOT_TOKEN\` (локально — в терминале, на хостинге — в настройках сервиса).
3. \`npm install\` и \`npm start\`.

## Как это работает

- \`src/bot.js\` — подключение к Telegram (long polling, публичный URL не нужен).
- \`src/reply.js\` — чистая функция ответа: сюда добавляют вызов модели, базу знаний или команды.
- \`test/reply.test.js\` — тесты на \`node --test\`; их же гоняет GitHub Actions (\`.github/workflows/ci.yml\`) после push.

## Запуск в GitHub Actions

Свой сервер не обязателен: workflow \`.github/workflows/bot.yml\` запускается по расписанию (каждые 5 минут) и вручную.

1. Запишите токен секретом репозитория: Settings → Secrets and variables → Actions → New repository secret с именем \`BOT_TOKEN\`. В CodeSage это делает поле «Записать секрет» в панели «GitHub» или агент инструментом \`github_set_secret\`: значение шифруется ключом репозитория и в чат не попадает.
2. Вкладка Actions → «Run Telegram Bot» → Run workflow.

Ограничения честные: задача GitHub ограничена 6 часами (в workflow стоит \`timeout-minutes: 350\`), запуск по расписанию может задерживаться, а long polling живёт, только пока задача запущена. Для бота круглосуточно нужен хостинг с постоянным процессом — workflow тогда остаётся проверкой, что бот стартует.

## Проверка

\`npm test\` — тесты логики, токен для них не нужен.
`,
    },
  ];
}

/**
 * Telegram Mini App: статическая страница, которая открывается внутри Telegram.
 *
 * SDK Telegram подключается с CDN мессенджера и сам сообщает, что мы внутри
 * приложения; в браузере (и в предпросмотре CodeSage) страница работает как
 * обычный сайт. Сборка не нужна — GitHub Actions выкладывает её на GitHub Pages.
 */
export function tgBotAppTemplate(name: string): ProjectFile[] {
  const pkg = JSON.stringify(
    {
      name: MINIAPP_PACKAGE,
      private: true,
      description: "Telegram Mini App: статическая страница без сборщика",
      scripts: { start: "npx serve ." },
    },
    null,
    2,
  );

  return [
    {
      path: "index.html",
      content: `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
    <link rel="stylesheet" href="./styles.css" />
    <script src="https://telegram.org/js/telegram-web-app.js"></script>
  </head>
  <body>
    <main class="container section-tight">
      <span class="eyebrow" id="app-mode">Открыто в браузере</span>
      <h1 class="hero-title" id="app-title">${name}</h1>
      <p class="muted" id="app-greeting">Загружаем…</p>

      <section class="grid">
        <article class="card reveal">
          <h3>Данные пользователя</h3>
          <p id="app-user">Приходят из Telegram: имя и id видны только внутри мессенджера.</p>
        </article>
        <article class="card reveal">
          <h3>Проверка в браузере</h3>
          <p>В предпросмотре CodeSage это обычная страница: SDK просто не находит Telegram.</p>
        </article>
        <article class="card reveal">
          <h3>Публикация</h3>
          <p>После push GitHub Actions выложит папку на GitHub Pages — ссылку укажете в BotFather.</p>
        </article>
      </section>
    </main>
    <script type="module" src="./src/app.js"></script>
  </body>
</html>
`,
    },
    {
      path: "styles.css",
      content: `${STARTER_STYLES}
.hero-title { margin: 16px 0 8px; font-size: clamp(1.75rem, 5vw, 2.5rem); }
`,
    },
    {
      path: "src/app.js",
      content: `// Telegram Mini App: SDK приходит из telegram-web-app.js. Если его нет
// (браузер, предпросмотр CodeSage) — страница ведёт себя как обычный сайт.
const webApp = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

const mode = document.getElementById("app-mode");
const greeting = document.getElementById("app-greeting");
const userLine = document.getElementById("app-user");

if (webApp) {
  webApp.ready();
  webApp.expand();

  const user = webApp.initDataUnsafe ? webApp.initDataUnsafe.user : null;

  if (mode) mode.textContent = "Telegram Mini App";
  if (greeting) {
    greeting.textContent = user
      ? "Привет, " + (user.first_name || "друг") + "!"
      : "Привет! Данные пользователя Telegram не пришли.";
  }
  if (userLine) {
    userLine.textContent = user
      ? "id: " + user.id + (user.username ? ", @" + user.username : "")
      : "Telegram не передал данные пользователя.";
  }
} else {
  if (mode) mode.textContent = "Браузерный предпросмотр";
  if (greeting) greeting.textContent = "Это Telegram Mini App: страница откроется внутри Telegram.";
  if (userLine) userLine.textContent = "В браузере данных пользователя нет — они приходят только из Telegram.";
}
`,
    },
    {
      path: "package.json",
      content: `${pkg}\n`,
    },
    {
      path: ".github/workflows/pages.yml",
      content: `name: Deploy to GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: \${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/configure-pages@v5
        with:
          # Pages может быть ещё не включён (github_enable_pages не вызван):
          # без enablement: true configure-pages падает «Get Pages site failed»
          # и деплой мини-приложения не доходит до публикации.
          enablement: true
      - uses: actions/upload-pages-artifact@v3
        with:
          path: .
      - id: deployment
        uses: actions/deploy-pages@v4
`,
    },
    {
      path: "README.md",
      content: `# ${name}

Telegram Mini App: статическая страница, которую Telegram открывает внутри себя. Сборщик не нужен — только \`index.html\`, \`styles.css\` и \`src/app.js\`.

## Как это работает

- \`<script src="https://telegram.org/js/telegram-web-app.js">\` даёт объект \`window.Telegram.WebApp\`.
- \`src/app.js\` берёт имя пользователя из \`initDataUnsafe\`; в браузере просто показывает предпросмотр.
- \`styles.css\` — стартовые токены и классы CodeSage: цвета, карточки, сетка.

## Публикация

1. Запушьте проект в репозиторий GitHub (панель «GitHub» в CodeSage).
2. Включите GitHub Pages: кнопка «Включить Pages» в панели «GitHub» CodeSage (то же делает агент инструментом \`github_enable_pages\`) или Settings → Pages → Source: GitHub Actions.
3. После push workflow \`.github/workflows/pages.yml\` выложит страницу и покажет её адрес.
4. В @BotFather: \`/newapp\` → выберите бота → укажите этот адрес.

Данные пользователя приходят из Telegram и подписываются — если будете сохранять их на сервере, проверяйте подпись \`initData\` на бэкенде.
`,
    },
  ];
}

/**
 * Android-приложение: web-часть в `www/` плюс Capacitor-обёртка.
 *
 * В браузере собирать APK нечем (нужны Android SDK и Gradle), поэтому шаблон
 * честно готовит репозиторий: `capacitor.config.json`, зависимости и workflow
 * `.github/workflows/android.yml`. После push в GitHub Actions собирает
 * `app-debug.apk` и кладёт его в артефакты запуска — оттуда файл скачивают.
 */
export function apkTemplate(name: string): ProjectFile[] {
  const pkg = JSON.stringify(
    {
      name: APK_PACKAGE,
      private: true,
      scripts: {
        "android:add": "cap add android",
        "android:sync": "cap sync android",
        "android:build": "cd android && ./gradlew assembleDebug",
      },
      dependencies: {
        "@capacitor/android": CAPACITOR_VERSION,
        "@capacitor/core": CAPACITOR_VERSION,
      },
      devDependencies: {
        "@capacitor/cli": CAPACITOR_VERSION,
      },
    },
    null,
    2,
  );

  const capacitorConfig = JSON.stringify(
    {
      appId: "com.codesage.app",
      appName: name,
      webDir: "www",
    },
    null,
    2,
  );

  return [
    {
      path: "www/index.html",
      content: `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
    <link rel="stylesheet" href="./styles.css" />
  </head>
  <body>
    <main class="container section-tight">
      <span class="eyebrow">Android · Capacitor</span>
      <h1 class="hero-title" id="app-title">${name}</h1>
      <p class="muted">Страница из папки <code>www</code> попадает в APK как есть: правьте её — и собирайте заново.</p>

      <div class="card">
        <h3>Проверка</h3>
        <p>Нажмите кнопку: счётчик работает и в предпросмотре, и в приложении.</p>
        <p class="actions">
          <button type="button" class="btn btn-accent" id="app-button">Нажать</button>
          <span id="app-counter">Нажатий: 0</span>
        </p>
      </div>
    </main>
    <script src="./app.js"></script>
  </body>
</html>
`,
    },
    {
      path: "www/styles.css",
      content: `${STARTER_STYLES}
.hero-title { margin: 16px 0 8px; font-size: clamp(1.75rem, 5vw, 2.5rem); }
.actions { display: flex; align-items: center; gap: 12px; margin: 12px 0 0; }
`,
    },
    {
      path: "www/app.js",
      content: `// Страница приложения: Capacitor открывает её из папки www.
const button = document.getElementById("app-button");
const counter = document.getElementById("app-counter");

let taps = 0;

if (button && counter) {
  button.addEventListener("click", () => {
    taps += 1;
    counter.textContent = "Нажатий: " + taps;
  });
}
`,
    },
    {
      path: "capacitor.config.json",
      content: `${capacitorConfig}\n`,
    },
    {
      path: "package.json",
      content: `${pkg}\n`,
    },
    {
      path: ".github/workflows/android.yml",
      content: `name: Android APK

on:
  push:
    branches: [main]
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 20

      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: "17"

      - uses: android-actions/setup-android@v3

      - name: Зависимости Capacitor
        run: npm install

      - name: Android-платформа
        run: npx cap add android

      - name: Синхронизация web-части
        run: npx cap sync android

      - name: Сборка debug APK
        run: |
          cd android
          chmod +x gradlew
          ./gradlew assembleDebug

      - uses: actions/upload-artifact@v4
        with:
          name: app-debug-apk
          path: android/app/build/outputs/apk/debug/app-debug.apk
`,
    },
    {
      path: "README.md",
      content: `# ${name}

Android-приложение на Capacitor: web-часть лежит в \`www/\`, нативная оболочка собирается Gradle.

## Что где

- \`www/index.html\`, \`www/styles.css\`, \`www/app.js\` — сам интерфейс, его видно в предпросмотре CodeSage.
- \`capacitor.config.json\` — \`appId\` и \`appName\` приложения; \`webDir\` указывает на \`www\`.
- \`package.json\` — зависимости Capacitor и команды сборки.
- \`.github/workflows/android.yml\` — сборка APK в GitHub Actions.

## Как получить APK

1. Запушьте проект в репозиторий GitHub (панель «GitHub» в CodeSage).
2. Откройте вкладку Actions → «Android APK» (или нажмите «Проверить сборку» в панели «GitHub» CodeSage — она покажет статус и ссылку на APK).
3. После сборки скачайте артефакт \`app-debug-apk\` — внутри \`app-debug.apk\`.

APK отладочный: его можно установить на телефон, но не опубликовать в Google Play.

## Локальная сборка

Нужны Node.js 20, JDK 17 и Android SDK:

\`\`\`
npm install
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
\`\`\`

Файл появится в \`android/app/build/outputs/apk/debug/app-debug.apk\`.
`,
    },
  ];
}


