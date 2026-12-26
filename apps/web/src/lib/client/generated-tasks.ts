import type { Task, TaskFile } from '@codesage/content/tasks/types';
import {
  normalizeAssignmentPath,
  parseAssignmentFiles,
  parseHiddenTests,
} from '@/lib/classes/assignment-logic';
import {
  DEFAULT_TASK_DIFFICULTY,
  DEFAULT_TASK_LANGUAGE,
  isTaskDifficulty,
  isTaskLanguage,
  taskDifficulty,
  type GeneratedLesson,
  type TaskDifficulty,
  type TaskLanguage,
} from '@/lib/classes/task-generation';

/**
 * Сгенерированные задачи на устройстве.
 *
 * Тело задачи (файлы + тесты) не хранится в БД: это личная практика, а не
 * задание класса. localStorage переживает перезагрузку и не требует сервера;
 * при разборе всё снова проходит те же валидаторы путей и размеров, что и API,
 * поэтому подменённый JSON не превращается в исполняемый файл вне песочницы.
 */

export const GENERATED_TASKS_KEY = 'codesage:generated-tasks:v1';
export const MAX_GENERATED_TASKS = 8;

export interface GeneratedTaskRecord extends GeneratedLesson {
  id: string;
  createdAt: number;
}

interface StoredGeneratedTasks {
  version: 1;
  items: GeneratedTaskRecord[];
}

/** Приватный режим/квота localStorage: переход в песочницу должен работать. */
const memory = new Map<string, GeneratedTaskRecord>();

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  return `task-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function readItems(): GeneratedTaskRecord[] {
  if (typeof window === 'undefined') return [];

  try {
    const raw = window.localStorage.getItem(GENERATED_TASKS_KEY);
    if (!raw) return [];

    const parsed = JSON.parse(raw) as Partial<StoredGeneratedTasks>;
    if (!Array.isArray(parsed.items)) return [];

    return parsed.items
      .map((item) => normalizeRecord(item))
      .filter((item): item is GeneratedTaskRecord => item !== null);
  } catch {
    return [];
  }
}

function normalizeRecord(value: unknown): GeneratedTaskRecord | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;

  if (typeof raw.id !== 'string' || raw.id.length === 0) return null;
  if (typeof raw.title !== 'string' || raw.title.trim().length < 3) return null;

  const files = parseAssignmentFiles(raw.files);
  if (!files.ok || files.value.length === 0) return null;

  const tests = parseHiddenTests(raw.testCases ?? raw.tests);
  if (!tests.ok || tests.value.length === 0) return null;

  const requestedEntry = typeof raw.entryFile === 'string' ? normalizeAssignmentPath(raw.entryFile) : '';
  const entryFile = files.value.some((file) => file.path === requestedEntry)
    ? requestedEntry
    : files.value[0].path;

  const difficulty: TaskDifficulty = isTaskDifficulty(raw.difficulty)
    ? raw.difficulty
    : DEFAULT_TASK_DIFFICULTY;
  const language: TaskLanguage = isTaskLanguage(raw.language)
    ? raw.language
    : DEFAULT_TASK_LANGUAGE;

  return {
    id: raw.id,
    title: raw.title.trim().slice(0, 80),
    description: typeof raw.description === 'string' ? raw.description.slice(0, 600) : '',
    code: files.value.find((file) => file.path === entryFile)?.content ?? files.value[0].content,
    tests: tests.value.map((test) => test.code).join('\n'),
    testCases: tests.value,
    files: files.value,
    entryFile,
    difficulty,
    language,
    createdAt: typeof raw.createdAt === 'number' && raw.createdAt > 0 ? raw.createdAt : Date.now(),
  };
}

/** Сохраняет задачу и возвращает её id для перехода в песочницу. */
export function saveGeneratedTask(lesson: GeneratedLesson): string {
  const record: GeneratedTaskRecord = {
    ...lesson,
    id: newId(),
    createdAt: Date.now(),
  };

  memory.set(record.id, record);
  if (typeof window === 'undefined') return record.id;

  const items = [record, ...readItems().filter((item) => item.id !== record.id)].slice(
    0,
    MAX_GENERATED_TASKS,
  );
  const payload: StoredGeneratedTasks = { version: 1, items };

  try {
    window.localStorage.setItem(GENERATED_TASKS_KEY, JSON.stringify(payload));
  } catch {
    // Квота localStorage: задача всё равно откроется по id из текущего перехода,
    // но после перезагрузки её может уже не быть.
  }

  return record.id;
}

export function loadGeneratedTask(id: string): GeneratedTaskRecord | null {
  return memory.get(id) ?? readItems().find((item) => item.id === id) ?? null;
}

/** Сохранённые задачи, новые сверху: список для страницы практики. */
export function listGeneratedTasks(): GeneratedTaskRecord[] {
  const stored = readItems();
  const known = new Set(stored.map((item) => item.id));
  const pending = [...memory.values()].filter((item) => !known.has(item.id));

  return [...pending, ...stored]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAX_GENERATED_TASKS);
}

/** Превращает запись из localStorage в задачу для общего интерфейса песочницы. */
export function generatedTaskToTask(record: GeneratedTaskRecord): Task {
  const level = taskDifficulty(record.difficulty);
  const language: TaskFile['language'] =
    record.language === 'javascript' ? 'javascript' : record.language === 'react' ? 'tsx' : 'typescript';

  return {
    id: record.id,
    title: record.title,
    category: 'state',
    severity: record.difficulty === 'senior' ? 'critical' : 'major',
    minutes: level.minutes,
    summary: record.description || record.title,
    symptom: record.description || 'Сгенерированная задача: найдите дефект и почините поведение.',
    entryFile: record.entryFile,
    files: record.files.map((file) => ({
      path: file.path,
      language,
      content: file.content,
    })),
    hints: [],
    question: 'Какой дефект в коде и почему он проявляется именно на этих данных?',
    generatedTests: record.testCases,
  };
}
