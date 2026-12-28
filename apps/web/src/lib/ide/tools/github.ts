/**
 * Инструменты публикации в GitHub. Сами определения — только схемы для модели:
 * исполняет их `executor.ts`, а сеть и токен живут на сервере (`/api/github/*`).
 * Токен в браузер не попадает даже транзитом: инструмент зовёт наш роут.
 */
export const githubTools = [
  {
    type: "function" as const,
    function: {
      name: "github_create_repo",
      description:
        "Создаёт новый пустой репозиторий в GitHub от имени подключённого аккаунта (с начальным коммитом README, ветка main) и возвращает owner/repo. Вызывай сразу, как только пользователь просит создать репозиторий или выложить проект: имя придумай из названия проекта (латиница, цифры, дефис) и не спрашивай его. Приватный по умолчанию (private: false — публичный).",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Имя репозитория: латиница, цифры, дефис (например, my-tg-bot)" },
          private: { type: "boolean", description: "true (по умолчанию) — приватный, false — публичный" },
          description: { type: "string", description: "Короткое описание репозитория (необязательно)" },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "github_push",
      description:
        "Отправляет проект песочницы в репозиторий GitHub одним коммитом: полный снимок (удалённые локально файлы удаляются и в репозитории). Репозиторий должен существовать — новый создаёт github_create_repo. Возвращает ссылку на коммит.",
      parameters: {
        type: "object",
        properties: {
          repo: { type: "string", description: "Репозиторий: owner/repo или ссылка на GitHub" },
          branch: { type: "string", description: "Ветка (по умолчанию main)" },
          message: { type: "string", description: "Сообщение коммита (необязательно)" },
        },
        required: ["repo"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "github_enable_pages",
      description:
        "Включает GitHub Pages и возвращает адрес страницы. Без branch — режим GitHub Actions (страницу выкладывает workflow deploy-pages, так работает шаблон «ТГ-бот: мини-приложение»). С branch — раздача файлов ветки напрямую.",
      parameters: {
        type: "object",
        properties: {
          repo: { type: "string", description: "Репозиторий: owner/repo" },
          branch: { type: "string", description: "Ветка для прямой раздачи (обычно не нужна)" },
        },
        required: ["repo"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "github_set_secret",
      description:
        "Записывает секрет GitHub Actions в репозиторий (например, BOT_TOKEN для Telegram-бота). Значение уходит на сервер, шифруется ключом GitHub и обратно не возвращается: не повторяй его в ответе. Если значения секрета у тебя нет — не выдумывай его: попроси пользователя вставить секрет в панели «GitHub» на вкладке «Изменения» или прислать его в чат. Нужен токен со scope repo.",
      parameters: {
        type: "object",
        properties: {
          repo: { type: "string", description: "Репозиторий: owner/repo" },
          name: { type: "string", description: "Имя секрета заглавными латинскими буквами (например, BOT_TOKEN)" },
          value: { type: "string", description: "Значение секрета (токен, ключ API) — не повторяй его в ответе" },
        },
        required: ["repo", "name", "value"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "github_check_build",
      description:
        "Проверяет сборки GitHub Actions и GitHub Pages: статусы последних запусков, ссылки, артефакты свежего запуска (APK — ссылка на скачивание zip) и адрес Pages. Ничего не меняет.",
      parameters: {
        type: "object",
        properties: {
          repo: { type: "string", description: "Репозиторий: owner/repo" },
          branch: { type: "string", description: "Фильтр по ветке (необязательно)" },
        },
        required: ["repo"],
      },
    },
  },
];
