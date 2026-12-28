import { SHELL_CAPABILITIES, SHELL_COMMANDS } from "../shell";
import { FILE_PAGE_CHARS } from "../file-page";

/**
 * Описание терминала — контракт для модели, а не реклама. Список команд
 * берётся из `SHELL_COMMANDS` (один источник с рантаймом), ограничения — из
 * `SHELL_CAPABILITIES`: раньше здесь было «ls, cat, npm install и т.д.», и
 * модель считала, что это настоящий shell, и звала `sed` с пайпами.
 */
export const TERMINAL_TOOL_DESCRIPTION = [
  "Выполняет ОДНУ команду в мини-терминале Web-IDE поверх файлов проекта (реального shell нет).",
  `Доступно только: ${SHELL_COMMANDS.join(", ")}.`,
  SHELL_CAPABILITIES,
  `cat отдаёт не больше ${FILE_PAGE_CHARS} символов и в подписи пишет offset продолжения — дальше читай read_file с offset и limit.`,
  "Размер файла виден в конце вывода cat и в ответе read_file.",
].join(" ");

export const terminalTools = [
  {
    type: "function" as const,
    function: {
      name: "run_terminal_command",
      description: TERMINAL_TOOL_DESCRIPTION,
      parameters: {
        type: "object",
        properties: {
          command: {
            type: "string",
            description:
              "Одна команда без пайпов и перенаправлений (например: ls src, cat src/app.js, mkdir -p .github/workflows)",
          },
        },
        required: ["command"],
      },
    },
  }
];