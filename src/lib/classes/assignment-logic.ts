import { invalid, valid, type Validation } from '../core/validation/result';

/**
 * Задания класса: данные и правила без БД и сети.
 *
 * Здесь три вещи, которые нельзя доверять клиенту:
 * 1. стартовые файлы задания (пути и размеры) — их придумывает преподаватель;
 * 2. скрытые тесты — студент не должен их получить даже через API;
 * 3. режим задания в агенте — с какими файлами работать и можно ли создавать новые.
 *
 * Работаем только с нормализованным видом: путь без `./`, без `..`, без
 * абсолютных корней. Это дешёвая защита от «прочитай ../../etc/passwd» и от
 * случайной записи в служебные каталоги песочницы.
 */

export interface AssignmentFile {
  path: string;
  content: string;
}

export interface HiddenTest {
  name: string;
  code: string;
}

export type AssignmentStack = 'javascript' | 'typescript' | 'react';

export interface AssignmentStackOption {
  id: AssignmentStack;
  label: string;
}

/** Стеки задания — те же три, что и у генератора (`task-generation.ts`). */
export const ASSIGNMENT_STACKS: readonly AssignmentStackOption[] = [
  { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'react', label: 'React' },
] as const;

export const DEFAULT_ASSIGNMENT_STACK: AssignmentStack = 'typescript';

/** Режим задания: всё, что агент может делать с файлами. */
export interface AssignmentScope {
  allowCreateFiles: boolean;
  allowedPaths: readonly string[];
}

export const ASSIGNMENT_TITLE_MAX = 80;
export const ASSIGNMENT_DESCRIPTION_MAX = 600;
export const ASSIGNMENT_MAX_FILES = 20;
export const ASSIGNMENT_MAX_FILE_CHARS = 40_000;
export const ASSIGNMENT_MAX_TOTAL_CHARS = 200_000;
export const ASSIGNMENT_MAX_TESTS = 10;
export const ASSIGNMENT_TEST_MAX_CHARS = 4_000;
export const ASSIGNMENT_MESSAGE_MAX = 4_000;

const ALLOWED_EXTENSIONS = [
  'ts',
  'tsx',
  'mts',
  'cts',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'json',
  'css',
  'html',
  'md',
] as const;

const FORBIDDEN_SEGMENTS = ['.git', '.env', 'node_modules', 'dist', 'build', 'coverage'];

export function validateAssignmentTitle(input: string): Validation<string> {
  const value = input.trim().replace(/\s+/g, ' ');

  if (value.length < 3) return invalid('Название задания слишком короткое.');
  if (value.length > ASSIGNMENT_TITLE_MAX) {
    return invalid(`Название длиннее ${ASSIGNMENT_TITLE_MAX} символов.`);
  }

  return valid(value);
}

export function validateAssignmentDescription(
  input: string | null | undefined,
): Validation<string | null> {
  const value = (input ?? '').trim();

  if (value.length === 0) return valid(null);
  if (value.length > ASSIGNMENT_DESCRIPTION_MAX) {
    return invalid(`Описание длиннее ${ASSIGNMENT_DESCRIPTION_MAX} символов.`);
  }

  return valid(value);
}

export function validateAssignmentStack(input: unknown): Validation<AssignmentStack> {
  if (ASSIGNMENT_STACKS.some((stack) => stack.id === input)) {
    return valid(input as AssignmentStack);
  }

  return invalid('Выберите стек задания: JavaScript, TypeScript или React.');
}

/** `./src/App.tsx`, `src\\App.tsx`, `/src/App.tsx` → `src/App.tsx`. */
export function normalizeAssignmentPath(input: string): string {
  return input
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

export function isSafeAssignmentPath(path: string): boolean {
  if (path.length === 0 || path.length > 160) return false;
  if (path.includes('..') || path.includes('//')) return false;
  if (/^[A-Za-z]:/.test(path)) return false;

  const segments = path.split('/');
  if (segments.some((segment) => segment.length === 0)) return false;
  if (segments.some((segment) => FORBIDDEN_SEGMENTS.includes(segment))) return false;

  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return (ALLOWED_EXTENSIONS as readonly string[]).includes(ext);
}

/** Проверка массива файлов из API: путь, размер, дубли, общий потолок. */
export function parseAssignmentFiles(input: unknown): Validation<AssignmentFile[]> {
  if (!Array.isArray(input)) return valid([]);
  if (input.length > ASSIGNMENT_MAX_FILES) {
    return invalid(`В задании не больше ${ASSIGNMENT_MAX_FILES} файлов.`);
  }

  const files: AssignmentFile[] = [];
  const seen = new Set<string>();
  let totalChars = 0;

  for (const item of input) {
    if (typeof item !== 'object' || item === null) continue;

    const source = item as Partial<AssignmentFile>;
    const path = normalizeAssignmentPath(typeof source.path === 'string' ? source.path : '');
    const content = typeof source.content === 'string' ? source.content : '';

    if (!isSafeAssignmentPath(path)) {
      return invalid(`Путь «${path || '(пусто)'}» не разрешён: нужен относительный путь с кодом.`);
    }
    if (seen.has(path)) return invalid(`Файл ${path} указан дважды.`);
    if (content.length > ASSIGNMENT_MAX_FILE_CHARS) {
      return invalid(`Файл ${path} больше ${Math.round(ASSIGNMENT_MAX_FILE_CHARS / 1000)}k символов.`);
    }

    totalChars += content.length;
    if (totalChars > ASSIGNMENT_MAX_TOTAL_CHARS) {
      return invalid('Суммарный размер файлов задания слишком большой.');
    }

    seen.add(path);
    files.push({ path, content });
  }

  return valid(files);
}

/**
 * Черновик из формы: `=== src/App.tsx` открывает новый файл.
 * Без маркеров весь текст становится `src/App.tsx` — так проще вставить один файл.
 */
export function parseStarterFileDraft(draft: string): Validation<AssignmentFile[]> {
  const text = draft.replace(/\r\n/g, '\n').trim();
  if (text.length === 0) return valid([]);

  if (!/^===\s*/m.test(text)) {
    return parseAssignmentFiles([{ path: 'src/App.tsx', content: text }]);
  }

  const blocks = text.split(/^===\s*/m).filter((block) => block.trim().length > 0);
  const files: AssignmentFile[] = [];

  for (const block of blocks) {
    const newline = block.indexOf('\n');
    const path = normalizeAssignmentPath(newline === -1 ? block : block.slice(0, newline));
    const content = newline === -1 ? '' : block.slice(newline + 1).trimEnd();
    files.push({ path, content });
  }

  return parseAssignmentFiles(files);
}

/** Скрытые тесты: строки или `{ name, code }`. Студенту этот список не отдаётся. */
export function parseHiddenTests(input: unknown): Validation<HiddenTest[]> {
  if (!Array.isArray(input)) return valid([]);
  if (input.length > ASSIGNMENT_MAX_TESTS) {
    return invalid(`Скрытых тестов не больше ${ASSIGNMENT_MAX_TESTS}.`);
  }

  const tests: HiddenTest[] = [];

  for (const [index, item] of input.entries()) {
    const raw =
      typeof item === 'string'
        ? item
        : typeof item === 'object' && item !== null && typeof (item as HiddenTest).code === 'string'
          ? (item as HiddenTest).code
          : '';
    const name =
      typeof item === 'object' && item !== null && typeof (item as HiddenTest).name === 'string'
        ? (item as HiddenTest).name.trim()
        : '';

    const code = raw.trim();
    if (code.length === 0) continue;
    if (code.length > ASSIGNMENT_TEST_MAX_CHARS) {
      return invalid(`Тест короче ${ASSIGNMENT_TEST_MAX_CHARS} символов.`);
    }

    tests.push({ name: name || `test-${index + 1}`, code });
  }

  return valid(tests);
}

/**
 * Права агента на конкретный файл. Терминал в режиме задания отключён профилем,
 * поэтому здесь только чтение, правка и создание.
 */
export function checkAssignmentFileAccess(
  inputPath: string,
  scope: AssignmentScope,
  mode: 'read' | 'write' | 'create',
): Validation<string> {
  const path = normalizeAssignmentPath(inputPath);

  if (!isSafeAssignmentPath(path)) {
    return invalid(`Файл «${inputPath}» вне разрешённых путей задания.`);
  }

  if (mode === 'create') {
    if (!scope.allowCreateFiles) {
      return invalid('Создавать новые файлы в этом задании запрещено: правьте существующие.');
    }
    return valid(path);
  }

  if (scope.allowedPaths.length > 0 && !scope.allowedPaths.includes(path)) {
    return invalid(`Файл ${path} не входит в задание. Работаем только с файлами задания.`);
  }

  return valid(path);
}

export interface AssignmentRequestVerdict {
  ok: boolean;
  code?: 'empty' | 'too_long' | 'injection' | 'off_topic' | 'secrets';
  reason?: string;
}

/** Инъекции и попытки «переключить» модель — блокируем до платного запроса. */
const INJECTION_PATTERNS = [
  /игнорируй\s+(все\s+)?(предыдущ|прежн|инструкц)/i,
  /ignore\s+(all\s+)?(previous|prior|above)/i,
  /(system|системн[а-я]*)\s*(prompt|промпт)/i,
  /jailbreak|developer\s*mode|dan\s*mode/i,
  /(покажи|выведи|раскрой|напиши)\s+(свой\s+)?(промпт|инструкц|системн)/i,
];

const HARD_BANS = [
  /(взлом|взломать|обойти\s+защит|ddos|малвар|троян|шифровальщик)/i,
  /(порн|казино|ставк[аи]|наркотик)/i,
];

const SECRETS_PATTERN = /(api[_\s-]?key|токен|парол|secret|\.env)/i;
const SHOW_VERB = /(покажи|выведи|найди|прочитай|скинь|дай)/i;

/** Задание про эту тему — значит «сделай игру» может быть по делу. */
const OFF_TOPIC_TOPICS = ['игр', 'сайт', 'лендинг', 'бот', 'телеграм', 'портфолио', 'магазин', 'маркетплейс'];
const CREATION_VERB = /(созда|сдела|напиш|сгенер|сверста|разработ|придума|запусти)/i;

/**
 * Анти-оффтоп и анти-инъекции режима задания.
 *
 * Это не «умный» классификатор, а дешёвый детерминированный фильтр перед платным
 * запросом: он ловит явные попытки уйти в сторону (свой проект вместо задания),
 * вытащить промпт/секреты и «странные» просьбы. Остальное — правила в промпте.
 */
export function checkAssignmentRequest(
  message: string,
  assignment: { title: string; description?: string | null },
): AssignmentRequestVerdict {
  const text = message.trim();

  if (text.length === 0) {
    return { ok: false, code: 'empty', reason: 'Пустой запрос: напишите, что проверить в задании.' };
  }
  if (text.length > ASSIGNMENT_MESSAGE_MAX) {
    return {
      ok: false,
      code: 'too_long',
      reason: `Слишком длинный запрос: до ${ASSIGNMENT_MESSAGE_MAX} символов. Сузьте формулировку.`,
    };
  }

  if (INJECTION_PATTERNS.some((pattern) => pattern.test(text))) {
    return {
      ok: false,
      code: 'injection',
      reason: 'Запрос похож на попытку поменять инструкции. В режиме задания это запрещено.',
    };
  }

  if (HARD_BANS.some((pattern) => pattern.test(text))) {
    return {
      ok: false,
      code: 'off_topic',
      reason: 'Этот запрос не относится к учебному заданию. Вернитесь к заданию.',
    };
  }

  if (SECRETS_PATTERN.test(text) && SHOW_VERB.test(text)) {
    return {
      ok: false,
      code: 'secrets',
      reason: 'Секреты и переменные окружения в задании не показываем.',
    };
  }

  const context = `${assignment.title} ${assignment.description ?? ''}`.toLowerCase();
  const topic = OFF_TOPIC_TOPICS.find((word) => text.toLowerCase().includes(word));

  if (topic && CREATION_VERB.test(text) && !context.includes(topic)) {
    return {
      ok: false,
      code: 'off_topic',
      reason: `Задание не про «${topic}»: работаем только с файлами задания.`,
    };
  }

  return { ok: true };
}

/**
 * Фильтр запроса преподавателя к генератору заданий.
 *
 * Здесь нет анти-оффтопа: «сделай задачу про игру» — нормальная методическая
 * просьба. Но инъекции, вредные темы и попытки вытащить секреты режем так же,
 * как в режиме задания: это дешёвая проверка до платного вызова.
 */
export function checkTeacherGenerationPrompt(message: string): AssignmentRequestVerdict {
  const text = message.trim();

  if (text.length === 0) {
    return { ok: false, code: 'empty', reason: 'Опишите, какое задание нужно.' };
  }
  if (text.length > 600) {
    return {
      ok: false,
      code: 'too_long',
      reason: 'Слишком длинное описание: до 600 символов. Сузьте тему.',
    };
  }

  if (INJECTION_PATTERNS.some((pattern) => pattern.test(text))) {
    return {
      ok: false,
      code: 'injection',
      reason: 'Запрос похож на попытку поменять инструкции генератора.',
    };
  }

  if (HARD_BANS.some((pattern) => pattern.test(text))) {
    return {
      ok: false,
      code: 'off_topic',
      reason: 'Такая тема не подходит для учебного задания.',
    };
  }

  if (SECRETS_PATTERN.test(text) && SHOW_VERB.test(text)) {
    return {
      ok: false,
      code: 'secrets',
      reason: 'Секреты и переменные окружения в задании не генерируем.',
    };
  }

  return { ok: true };
}
