import { FREE_ATTEMPTS, HINT_LEVELS, MAX_HINT_LEVEL } from '@codesage/content/tutor/hints';

/**
 * Собирает динамическую часть промпта для учебного контура.
 *
 * `attempts` — сколько раз студент уже просил помощь на этом шаге. Именно
 * попытка, а не «сообщение в чате», двигает уровень подсказки: 1 — класс
 * проблемы, 3 — конкретный файл/функция, 5 — готовое решение. После
 * FREE_ATTEMPTS наставник меняет формулировку и предлагает соседний шаг,
 * иначе разговор ходит по кругу.
 *
 * Префикс кэша (`cachePrefix`) этот текст не трогает: он уходит в отдельное
 * user-сообщение внутри контура.
 */

/** Уровни и лимит попыток берутся из контента — один источник правды. */
export { FREE_ATTEMPTS, MAX_HINT_LEVEL };

/** С этой попытки наставник может выдать готовый код обычным текстом. */
export const READY_CODE_ATTEMPTS = 3;

/** Длинный файл в промпт не влезет: код студента режем до разумного куска. */
export const MAX_STUDENT_CODE_CHARS = 6_000;

export function hintLevelForAttempts(attempts: number): number {
  if (attempts <= 0) return 0;
  return Math.min(attempts, MAX_HINT_LEVEL);
}

export function hintRuleFor(level: number) {
  const index = Math.min(Math.max(level, 1), MAX_HINT_LEVEL) - 1;
  return HINT_LEVELS[index] ?? HINT_LEVELS[HINT_LEVELS.length - 1];
}

/** Человекочитаемое название уровня для UI («локализация», «готовое решение»). */
export function hintLabelFor(level: number): string | null {
  if (level <= 0) return null;
  return hintRuleFor(level).description;
}

export interface TutorPromptOptions {
  /** Соседний незакрытый шаг: предлагаем его, если попытки кончились. */
  nextStepTitle?: string | null;
}

export function buildStudentDynamicPrompt(
  userCode: string,
  requestCount: number,
  errorMessage?: string,
  options: TutorPromptOptions = {},
): string {
  const attempts = Math.max(1, Math.trunc(requestCount));
  const level = hintLevelForAttempts(attempts);
  const rule = hintRuleFor(level);
  const code = userCode.trim();

  const parts: string[] = [
    `=== СОСТОЯНИЕ ПОПЫТКИ ===`,
    `Пользователь обратился за помощью: ${attempts}-й раз. Уровень подсказки: ${level} из ${MAX_HINT_LEVEL} (${rule.description}).`,
  ];

  if (errorMessage && errorMessage.trim().length > 0) {
    parts.push(`Ошибка компиляции/тестов: ${errorMessage.trim().slice(0, 500)}`);
  }

  if (code.length > 0) {
    const clipped = code.slice(0, MAX_STUDENT_CODE_CHARS);
    const suffix = code.length > MAX_STUDENT_CODE_CHARS ? '\n// … код обрезан' : '';
    parts.push(`=== ТЕКУЩИЙ КОД СТУДЕНТА ===\n\`\`\`\n${clipped}${suffix}\n\`\`\``);
  }

  parts.push(
    `=== ФОРМАТ ОТВЕТА (уровень ${level}) ===\n` +
      `Это ограничение на форму ответа, а не тема разговора: тему задаёт вопрос пользователя.\n` +
      rule.promptInstruction,
  );

  if (attempts > FREE_ATTEMPTS) {
    const neighbour = options.nextStepTitle
      ? ` или предложи вернуться к соседнему шагу «${options.nextStepTitle}»`
      : '';
    parts.push(
      `=== ПОПЫТКИ КОНЧАЮТСЯ ===\n` +
        `Студент пробует ${attempts}-й раз. Не повторяй прошлую формулировку: назови причину иначе` +
        `${neighbour}. Если после этого не выходит — предложи разобрать более простой шаг.`,
    );
  }

  if (attempts >= READY_CODE_ATTEMPTS) {
    parts.push(
      `=== ГОТОВЫЙ КОД ТЕКСТОМ ===\n` +
        `С ${READY_CODE_ATTEMPTS}-й попытки можно выдать готовый код в обычном markdown-блоке кода. ` +
        `Не оформляй правку как SEARCH/REPLACE-патч: в учебном контуре патчи не применяются автоматически. ` +
        `Студент скопирует код из ответа сам — сначала коротко объясни, что именно меняется.`,
    );
  }

  return parts.join('\n\n');
}
