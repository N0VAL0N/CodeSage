export const gitTools = [
  {
    type: "function" as const,
    function: {
      name: "git_init",
      description:
        "Инициализирует локальный git-репозиторий (ветка main). Нужен перед первым git_commit. Сеть не используется: коммиты локальные.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "git_commit",
      description:
        "Делает коммит со всеми изменениями рабочего каталога. Вызывай, когда шаг задачи завершён и код собирается.",
      parameters: {
        type: "object",
        properties: { message: { type: "string", description: "Сообщение коммита (по делу)" } },
        required: ["message"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "git_status",
      description: "Показывает, что изменено и ещё не закоммичено. Дешевле, чем перечитывать файлы.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "git_log",
      description: "История коммитов песочницы: что агент уже сделал раньше.",
      parameters: {
        type: "object",
        properties: {
          depth: { type: "number", description: "Сколько последних коммитов вернуть" },
        },
      },
    },
  },
];
