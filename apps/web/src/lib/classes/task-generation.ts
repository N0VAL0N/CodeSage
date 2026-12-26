import type { AssignmentFile, HiddenTest } from './assignment-logic';

/**
 * Параметры генератора задач и общий контракт ответа.
 *
 * Модуль чистый: его использует и сервер (`/api/lessons/generate`), и клиент
 * (`/tasks`), чтобы список сложностей и стеков не расходился между формой и
 * валидацией. Сложность — это не только подпись: от неё зависят размер кода,
 * число файлов и количество проверок.
 */

export type TaskDifficulty = 'junior' | 'middle' | 'senior';
export type TaskLanguage = 'javascript' | 'typescript' | 'react';

export interface TaskDifficultyOption {
  id: TaskDifficulty;
  label: string;
  description: string;
  /** Сколько файлов просим у модели. */
  files: number;
  /** Сколько проверок просим у модели. */
  tests: number;
  /** Ориентир по времени решения. */
  minutes: number;
}

export interface TaskLanguageOption {
  id: TaskLanguage;
  label: string;
  description: string;
  extension: 'js' | 'ts' | 'tsx';
}

export const TASK_DIFFICULTIES: readonly TaskDifficultyOption[] = [
  {
    id: 'junior',
    label: 'Junior',
    description: 'Один файл, короткая функция и 2 проверки. 10–15 минут.',
    files: 1,
    tests: 2,
    minutes: 15,
  },
  {
    id: 'middle',
    label: 'Middle',
    description: 'Один-два файла, 3 проверки и работа с данными. 20–30 минут.',
    files: 2,
    tests: 3,
    minutes: 25,
  },
  {
    id: 'senior',
    label: 'Senior',
    description: 'Два-три файла, 4–5 проверок и побочные эффекты. 35–45 минут.',
    files: 3,
    tests: 5,
    minutes: 40,
  },
] as const;

export const TASK_LANGUAGES: readonly TaskLanguageOption[] = [
  {
    id: 'javascript',
    label: 'JavaScript',
    description: 'Чистый JS без типов: функции, массивы, объекты.',
    extension: 'js',
  },
  {
    id: 'typescript',
    label: 'TypeScript',
    description: 'Типы, интерфейсы и строгие сигнатуры.',
    extension: 'ts',
  },
  {
    id: 'react',
    label: 'React',
    description: 'TSX-компоненты и хуки; тесты проверяют чистую логику.',
    extension: 'tsx',
  },
] as const;

export const DEFAULT_TASK_DIFFICULTY: TaskDifficulty = 'middle';
export const DEFAULT_TASK_LANGUAGE: TaskLanguage = 'typescript';
export const DEFAULT_PRACTICE_TOPIC = 'Основы выбранного стека: функции, данные и обработка ошибок';

/** Ответ генератора: одинаковый для преподавателя и личной практики. */
export interface GeneratedLesson {
  title: string;
  description: string;
  /** Содержимое входного файла — для совместимости с редактором преподавателя. */
  code: string;
  /** Тесты строками — для формы преподавателя. */
  tests: string;
  testCases: HiddenTest[];
  files: AssignmentFile[];
  entryFile: string;
  difficulty: TaskDifficulty;
  language: TaskLanguage;
}

export function isTaskDifficulty(value: unknown): value is TaskDifficulty {
  return TASK_DIFFICULTIES.some((item) => item.id === value);
}

export function isTaskLanguage(value: unknown): value is TaskLanguage {
  return TASK_LANGUAGES.some((item) => item.id === value);
}

export function taskDifficulty(id: TaskDifficulty): TaskDifficultyOption {
  return TASK_DIFFICULTIES.find((item) => item.id === id) ?? TASK_DIFFICULTIES[1];
}

export function taskLanguage(id: TaskLanguage): TaskLanguageOption {
  return TASK_LANGUAGES.find((item) => item.id === id) ?? TASK_LANGUAGES[1];
}

/** Промпт пользователю модели: сложность, стек и тема в одном сообщении. */
export function buildTaskGenerationPrompt(
  topic: string,
  difficulty: TaskDifficulty,
  language: TaskLanguage,
): string {
  const level = taskDifficulty(difficulty);
  const stack = taskLanguage(language);
  const cleanTopic = topic.trim() || DEFAULT_PRACTICE_TOPIC;

  return [
    `Сложность: ${level.label} — ${level.description}`,
    `Стек: ${stack.label}. ${stack.description}`,
    `Создай ровно ${level.files} файл(а/ов) и ${level.tests} проверки.`,
    `Тема: ${cleanTopic}`,
    'Все проверяемые функции должны быть доступны через экспорт входного файла; относительные импорты — только внутри выданных файлов.',
    'Не используй DOM, fetch, таймеры, npm-пакеты и асинхронные тесты.',
  ].join('\n');
}

/** Путь входного файла, если модель не прислала `entryFile`. */
export function defaultEntryFile(language: TaskLanguage): string {
  return `src/task.${taskLanguage(language).extension}`;
}

/**
 * Вырезает первый цельный JSON-объект из ответа модели.
 *
 * `JSON.parse` падает, если модель добавила «Вот задание:» перед объектом или
 * markdown-ограничители вокруг него. Ищем границы по скобкам, но не считаем
 * скобки внутри строк: иначе `}` в тексте задания оборвал бы объект раньше
 * времени. Возвращаем `null`, если объекта нет или он не закрыт — вызывающий
 * код превращает это в понятную ошибку без списания генерации.
 */
export function extractJsonObject(text: string): string | null {
  const source = text.replace(/^\uFEFF/, '').trim();
  const start = source.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < source.length; index += 1) {
    const char = source[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }

  return null;
}
