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
      description: "Создаёт НОВЫЙ файл. Существующий файл этим инструментом не перезаписывается — для правок верни SEARCH/REPLACE-патч. ВАЖНО: все файлы, кроме package.json и конфигов, ОБЯЗАТЕЛЬНО клади в папку 'src/' (например, 'src/App.tsx', 'src/main.tsx'). Не пиши их в корень.",
      parameters: {
        type: "object",
        properties: { 
          path: { type: "string", description: "Путь к файлу (например, src/App.tsx)" }, 
          content: { type: "string", description: "Полный код файла" } 
        },
        required: ["path", "content"],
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