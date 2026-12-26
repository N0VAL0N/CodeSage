/**
 * Разбор и валидация аргументов инструментов агента.
 *
 * Модель присылает аргументы строкой JSON. Обрывы стрима, `{}` вместо
 * аргументов и `content: "placeholder"` уже приводили к тому, что инструмент
 * исполнялся с пустым путём или создавал файл-заглушку. Поэтому разбор и
 * проверки живут здесь: их используют и сервер, и раннер, и исполнитель.
 *
 * Модуль чистый: без OpenAI, DOM и окружения.
 */

/** Минимальная длина реального содержимого файла: короче — заглушка. */
export const MIN_FILE_CONTENT_CHARS = 10;

/**
 * Максимум символов в одном вызове create_file/append_file.
 *
 * Один вызов = один кусок файла. Модель физически не может надёжно вернуть
 * большой файл одним JSON-аргументом: ответ обрывается по лимиту вывода, JSON
 * остаётся неполным, а инструмент не исполняется. Поэтому новый файл
 * собирается из частей: create_file (первая) → append_file (остальные) или
 * SEARCH/REPLACE-патчи.
 *
 * Исключение — create_file с `overwrite: true`: это осознанная замена файла
 * целиком, и размер здесь не ограничиваем. Без overwrite лимит остаётся
 * защитой от обрыва JSON и случайной перезаписи.
 */
export const MAX_FILE_CHUNK_CHARS = 10_000;

/** Маркер ошибки размера: по нему раннер понимает, что модель повторила большой вызов. */
export const FILE_TOO_LARGE_MARKER = 'Файл слишком большой для одного вызова';

/** Явные маркеры заглушки: даже если строка длиннее лимита. */
const PLACEHOLDER_CONTENT =
  /^(?:(?:\/\/|\/\*|#|<!--)\s*)?(?:placeholder|todo|tbd|fixme|заглушка)(?:\s*(?:\*\/|-->))?$/iu;

export interface ParsedToolArguments {
  /** JSON полный и является объектом. */
  ok: boolean;
  args: Record<string, unknown>;
  /** Исходная строка как пришла от модели (для диагностики). */
  raw: string;
  error?: string;
}

function errorMessage(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'пустая строка аргументов';
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return 'JSON неполный: нет открывающей или закрывающей скобки';
  }
  return 'JSON не разбирается: проверь кавычки и запятые';
}

/**
 * Строгий разбор аргументов tool_call.
 *
 * Пустая строка допустима только как «аргументов нет» (`{}`). Любая непустая
 * строка обязана быть полным JSON-объектом: неполный фрагмент из стрима нельзя
 * превращать в `{}` и исполнять — иначе `path` молча теряется.
 */
export function parseToolArguments(raw: string | null | undefined): ParsedToolArguments {
  const source = raw ?? '';
  const trimmed = source.trim();

  if (!trimmed) return { ok: true, args: {}, raw: source };
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return { ok: false, args: {}, raw: source, error: errorMessage(source) };
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {
        ok: false,
        args: {},
        raw: source,
        error: 'аргументы должны быть JSON-объектом',
      };
    }
    return { ok: true, args: parsed as Record<string, unknown>, raw: source };
  } catch {
    return { ok: false, args: {}, raw: source, error: errorMessage(source) };
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Файл не влезает в один вызов — говорим модели, как разбить его на части. */
export function oversizedFileMessage(toolName: string, length: number): string {
  return `Ошибка: ${FILE_TOO_LARGE_MARKER} (${toolName}: ${length} символов, максимум ${MAX_FILE_CHUNK_CHARS}). Разбей на части: создай файл с первой частью (до ${MAX_FILE_CHUNK_CHARS} символов), затем дополняй через append_file или патчи (SEARCH/REPLACE).`;
}

/** Текст ошибки говорит, что вызов слишком большой и его нужно разбить. */
export function isFileTooLargeError(message: string | null | undefined): boolean {
  return Boolean(message && message.includes(FILE_TOO_LARGE_MARKER));
}

/** Содержимое файла — заглушка, а не рабочий результат. */
export function isPlaceholderContent(content: string): boolean {
  const trimmed = content.trim();
  if (trimmed.length < MIN_FILE_CONTENT_CHARS) return true;
  return PLACEHOLDER_CONTENT.test(trimmed);
}

/**
 * Проверка до утверждения и исполнения tool_call. Возвращает текст ошибки для
 * модели или null. Сообщения намеренно называют инструмент и аргумент: модель
 * должна понять, что именно повторить, а не слать тот же пустой вызов.
 */
export function validateToolCallBeforeExecution(
  toolName: string,
  args: Record<string, unknown>,
): string | null {
  const path = text(args.path).trim();

  if (toolName === 'create_file') {
    if (!path) {
      return 'Ошибка: Ты вызвал create_file без path. Укажи path первым аргументом и повтори вызов с path и content.';
    }
    if (typeof args.content !== 'string') {
      return 'Ошибка: create_file: content обязателен; повтори вызов с path и content.';
    }
    // overwrite: true — осознанная замена файла целиком, размер не режем.
    // Без overwrite действует лимит: новый файл собирается частями.
    if (args.overwrite !== true && args.content.length > MAX_FILE_CHUNK_CHARS) {
      return oversizedFileMessage(toolName, args.content.length);
    }
    return null;
  }

  if (toolName === 'append_file') {
    if (!path) {
      return 'Ошибка: Ты вызвал append_file без path. Укажи path первым аргументом и повтори вызов.';
    }
    if (typeof args.content !== 'string' || !args.content.trim()) {
      return 'Ошибка: append_file: content обязателен и не может быть пустым; повтори вызов с path и content.';
    }
    if (args.content.length > MAX_FILE_CHUNK_CHARS) {
      return oversizedFileMessage(toolName, args.content.length);
    }
    return null;
  }

  if (toolName === 'delete_file' && !path) {
    return 'Ошибка: Ты вызвал delete_file без path. Укажи path первым аргументом и повтори вызов.';
  }

  if (toolName === 'read_file' && !path) {
    return 'Ошибка: Ты вызвал read_file без path. Укажи path первым аргументом и повтори вызов.';
  }

  return null;
}

/** Короткая строка аргументов для лога/события: не раздувает чат содержимым файла. */
export function formatToolArgsForLog(
  args: Record<string, unknown> | undefined,
  rawArgs?: string,
  maxChars = 800,
): string {
  if (rawArgs && rawArgs.trim()) {
    return rawArgs.length > maxChars ? `${rawArgs.slice(0, maxChars)}…` : rawArgs;
  }

  try {
    const json = JSON.stringify(args ?? {});
    return json.length > maxChars ? `${json.slice(0, maxChars)}…` : json;
  } catch {
    return '{}';
  }
}
