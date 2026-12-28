export const fsTools = [
  {
    type: "function" as const,
    function: {
      name: "read_file",
      description:
        "Читает файл целиком: постраничного чтения нет, размер виден сразу по ответу (в терминале — ещё и в конце вывода cat). Искать по проекту — search_code.",
      parameters: { 
        type: "object", 
        properties: { path: { type: "string" } }, 
        required: ["path"] 
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "create_file",
      description: "Создаёт файл. Существующий файл без overwrite: true не перезаписывается — для точечной правки верни минимальный SEARCH/REPLACE-патч (1–10 строк), а для замены файла целиком передай overwrite: true (размер в этом режиме не ограничен). Новый файл без overwrite — не больше 10 000 символов: большой файл создай первой частью, затем дописывай через append_file. ВАЖНО: все файлы, кроме package.json и конфигов, ОБЯЗАТЕЛЬНО клади в папку 'src/' (например, 'src/App.tsx', 'src/main.tsx'). Не пиши их в корень.",
      parameters: {
        type: "object",
        properties: { 
          path: { type: "string", description: "Путь к файлу (например, src/App.tsx)" }, 
          content: { type: "string", description: "Код файла или его первая часть (без overwrite — до 10 000 символов; с overwrite: true — любой размер)" },
          overwrite: {
            type: "boolean",
            description: "true — перезаписать существующий файл целиком без лимита размера; по умолчанию false",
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
        "Дописывает содержимое в конец существующего файла. Используй для больших файлов: сначала create_file с первой частью (до 10 000 символов), затем append_file с остальными частями по порядку. Файла ещё нет — сначала create_file. Текст добавляется ровно как передан, поэтому сам ставь нужный перевод строки между частями.",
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