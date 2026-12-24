/**
 * Команды палитры `Cmd/Ctrl+K`.
 *
 * Данные и поиск живут отдельно от React: список команд — это данные (файлы,
 * действия, контуры), а скоринг — чистая функция, которую видно в тестах.
 */

export interface Command {
  id: string;
  title: string;
  group: string;
  hint?: string;
}

/** Действия воркспейса. Идентификатор — контракт с обработчиком в панели. */
export const ACTION_COMMANDS: readonly Command[] = [
  { id: "build", title: "Собрать и запустить предпросмотр", group: "Песочница" },
  { id: "checkpoint", title: "Сделать git-чекпоинт", group: "История" },
  { id: "open-folder", title: "Открыть папку на диске", group: "Файлы" },
  { id: "save-folder", title: "Записать правки в папку", group: "Файлы" },
  { id: "export-zip", title: "Скачать проект ZIP-архивом", group: "Файлы" },
  { id: "reset-sandbox", title: "Сбросить песочницу и снимок", group: "Песочница" },
  { id: "pane-files", title: "Показать файлы", group: "Панели" },
  { id: "pane-code", title: "Показать редактор", group: "Панели" },
  { id: "pane-preview", title: "Показать предпросмотр", group: "Панели" },
  { id: "tab-mentor", title: "Перейти к наставнику", group: "Чат" },
  { id: "tab-agent", title: "Перейти к агенту", group: "Чат" },
  { id: "layout-reset", title: "Вернуть раскладку по умолчанию", group: "Панели" },
];

/** Файлы песочницы как команды «открыть файл». */
export function fileCommands(files: readonly string[], limit = 400): Command[] {
  return files.slice(0, limit).map((path) => ({
    id: `file:${path}`,
    title: path,
    group: "Файлы",
    hint: "открыть",
  }));
}

export function contourCommands(
  contours: ReadonlyArray<{ id: string; title: string; label?: string }>,
): Command[] {
  return contours.map((contour) => ({
    id: `contour:${contour.id}`,
    title: `Контур: ${contour.label ?? contour.title}`,
    group: "Контур",
  }));
}

export function buildCommands(input: {
  files: readonly string[];
  contours: ReadonlyArray<{ id: string; title: string; label?: string }>;
  /** В учебном режиме команда «Перейти к агенту» не нужна. */
  allowAgent?: boolean;
}): Command[] {
  const actions =
    input.allowAgent === false
      ? ACTION_COMMANDS.filter((command) => command.id !== "tab-agent")
      : ACTION_COMMANDS;

  return [...actions, ...contourCommands(input.contours), ...fileCommands(input.files)];
}

/**
 * Оценка совпадения: 0 — пустой запрос, больше — лучше.
 * `null` — команда не подходит под запрос.
 */
export function matchScore(text: string, query: string): number | null {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return 0;

  const haystack = text.toLowerCase();
  const index = haystack.indexOf(needle);
  if (index === 0) return 1000;
  if (index > 0) return 800 - Math.min(index, 200);

  // Подпоследовательность: «пкф» находит «Показать файлы».
  let cursor = 0;
  let gaps = 0;
  for (const char of needle) {
    const found = haystack.indexOf(char, cursor);
    if (found === -1) return null;
    gaps += found - cursor;
    cursor = found + 1;
  }

  return Math.max(1, 400 - Math.min(gaps, 300));
}

/** Отфильтрованный и отсортированный список: стабильный порядок при равных очках. */
export function filterCommands(commands: readonly Command[], query: string, limit = 40): Command[] {
  const scored: Array<{ command: Command; score: number; order: number }> = [];

  commands.forEach((command, order) => {
    const score = matchScore(`${command.title} ${command.hint ?? ""} ${command.group}`, query);
    if (score !== null) scored.push({ command, score, order });
  });

  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.slice(0, limit).map((item) => item.command);
}
