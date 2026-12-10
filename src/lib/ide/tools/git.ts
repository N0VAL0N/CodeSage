export const gitTools = [
  {
    type: "function" as const,
    function: {
      name: "git_init",
      description: "Инициализирует Git-репозиторий.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "git_commit",
      description: "Делает коммит с изменениями.",
      parameters: {
        type: "object",
        properties: { message: { type: "string" } },
        required: ["message"],
      },
    },
  }
];