export const fsTools = [
  {
    type: "function" as const,
    function: {
      name: "read_file",
      description: "Читает содержимое файла.",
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
      description: "Создаёт файл. Существующий файл без overwrite: true не перезаписывается — для точечной правки верни минимальный SEARCH/REPLACE-патч (1–10 строк), а для замены файла целиком передай overwrite: true. ВАЖНО: все файлы, кроме package.json и конфигов, ОБЯЗАТЕЛЬНО клади в папку 'src/' (например, 'src/App.tsx', 'src/main.tsx'). Не пиши их в корень.",
      parameters: {
        type: "object",
        properties: { 
          path: { type: "string", description: "Путь к файлу (например, src/App.tsx)" }, 
          content: { type: "string", description: "Полный код файла" },
          overwrite: {
            type: "boolean",
            description: "true — перезаписать существующий файл целиком; по умолчанию false",
          },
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