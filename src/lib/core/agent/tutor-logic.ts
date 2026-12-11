import { HINT_LEVELS } from "../../../content/tutor/hints";

/**
 * Собирает динамическую часть промпта для учебного контура.
 * В зависимости от количества попыток (requestCount) дает модели разные инструкции.
 */
export function buildStudentDynamicPrompt(
  userCode: string, 
  requestCount: number,
  errorMessage?: string
): string {
  // Берем уровень подсказки (если попыток больше 5, выдаем последний)
  const currentLevel = Math.min(requestCount, HINT_LEVELS.length);
  const hintRule = HINT_LEVELS.find(h => h.level === currentLevel) || HINT_LEVELS[HINT_LEVELS.length - 1];

  let prompt = `
=== ТЕКУЩЕЕ СОСТОЯНИЕ ===
Попытка студента: ${requestCount} из 5.
${errorMessage ? `Ошибка компиляции/тестов: ${errorMessage}` : ""}

=== ТЕКУЩИЙ КОД СТУДЕНТА ===
\`\`\`
${userCode}
\`\`\`
`;

  // Добавляем инструкцию для конкретного уровня
  prompt += `
=== ТВОЯ ЗАДАЧА СЕЙЧАС ===
${hintRule.promptInstruction}
`;

  // Если это последний уровень, разрешаем выдать патч
  if (currentLevel >= 4) {
    prompt += `
=== ФОРМАТ ОТВЕТА ===
Если ты даешь решение (уровень 4 или 5), используй формат:
<<<<<<< SEARCH
старый код
=======
новый код
>>>>>>> REPLACE
`;
  }

  return prompt;
}