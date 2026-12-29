import { FILE_PAGE_CHARS } from '@/lib/ide/file-page';

export const fsTools = [
  {
    type: "function" as const,
    function: {
      name: "read_file",
      description:
        `Читает файл. За вызов возвращается до ${FILE_PAGE_CHARS} символов с подписью «показаны строки … из …». Способы: start/end — строки start..end (номера строк от 1); symbol: "имя" — объявление функции или класса целиком; outline: true — оглавление файла (объявления и строки, без тела); offset/limit — срез по символам. Не читай файл целиком, если нужен один фрагмент: возьми outline, symbol или start/end. Искать по проекту — search_code (можно с context).`,
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Путь к файлу (например, src/App.tsx)" },
          start: {
            type: "number",
            description: "Первая строка фрагмента (от 1). Вместе с end читает только эти строки.",
          },
          end: {
            type: "number",
            description: "Последняя строка фрагмента (включительно). Без end — до конца файла в пределах лимита.",
          },
          symbol: {
            type: "string",
            description: "Имя функции/класса: вернёт только его объявление (ищется по оглавлению файла).",
          },
          outline: {
            type: "boolean",
            description: "true — вернуть оглавление файла (объявления с номерами строк) вместо текста.",
          },
          offset: {
            type: "number",
            description:
              "С какого символа читать (по умолчанию 0). Для продолжения бери offset из подписи предыдущего ответа.",
          },
          limit: {
            type: "number",
            description: `Сколько символов вернуть (не больше ${FILE_PAGE_CHARS}): больше лимита не отдаём.`,
          },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "create_file",
      description: "Создаёт файл. Новый файл пиши целиком одним вызовом — размер не ограничен, разбивать его на части не нужно. Существующий файл без overwrite: true не перезаписывается — для точечной правки верни минимальный SEARCH/REPLACE-патч (1–10 строк); заменить существующий файл целиком можно через overwrite: true, но не больше 10 000 символов за вызов (больше — частями через append_file или патчами). ВАЖНО: все файлы, кроме package.json и конфигов, ОБЯЗАТЕЛЬНО клади в папку 'src/' (например, 'src/App.tsx', 'src/main.tsx'). Не пиши их в корень.",
      parameters: {
        type: "object",
        properties: { 
          path: { type: "string", description: "Путь к файлу (например, src/App.tsx)" }, 
          content: { type: "string", description: "Код файла целиком или (с overwrite: true) — до 10 000 символов" },
          overwrite: {
            type: "boolean",
            description: "true — перезаписать существующий файл целиком (до 10 000 символов за вызов); по умолчанию false",
          },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "append_file",
      description:
        "Дописывает содержимое в конец существующего файла. Нужен, когда файл уже есть, а в него надо добавить ещё кусок: не больше 10 000 символов за вызов. Файла ещё нет — сначала create_file (новый файл создаётся целиком и без лимита). Текст добавляется ровно как передан, поэтому сам ставь нужный перевод строки между частями.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Путь к существующему файлу (например, src/styles.css)" },
          content: { type: "string", description: "Следующая часть файла (не больше 10 000 символов)" },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "delete_file",
      description:
        "Удаляет файл из песочницы. Удаление обратимо: перед работой агента создаётся чекпоинт, и файл можно вернуть откатом. Используй для мёртвого кода, который больше нигде не импортируется; сначала убедись через search_code, что на файл нет ссылок. Не удаляй нужные файлы.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Путь к файлу (например, src/OldCounter.tsx)" },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "start_preview",
      description: "Собирает код и запускает предпросмотр в браузере. Вызывай ТОЛЬКО после того, как создал все файлы.",
      parameters: { type: "object", properties: {} },
    },
  }
];