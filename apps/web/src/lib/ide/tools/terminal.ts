export const terminalTools = [
  {
    type: "function" as const,
    function: {
      name: "run_terminal_command",
      description: "Выполняет команду в терминале Web-IDE (ls, cat, npm install и т.д.).",
      parameters: {
        type: "object",
        properties: { command: { type: "string", description: "Команда для выполнения" } },
        required: ["command"],
      },
    },
  }
];