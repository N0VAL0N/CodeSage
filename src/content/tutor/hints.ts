export interface HintLevel {
  level: number;
  description: string;
  promptInstruction: string;
}

export const HINT_LEVELS: HintLevel[] = [
  {
    level: 1,
    description: "Общая проблема",
    promptInstruction: "Пользователь попросил помощь впервые. НЕ пиши код. Укажи только на класс проблемы (например, 'Здесь проблема с оптимизацией' или 'Обрати внимание на асинхронность'). Задай 1 наводящий вопрос."
  },
  {
    level: 2,
    description: "Локализация",
    promptInstruction: "Пользователь просит помощь второй раз. Укажи на конкретную концепцию или строку (например, 'Бесконечный цикл в useEffect', 'Ты забыл await'). Дай 1 короткую подсказку, как это исправить, но не пиши готовый код."
  },
  {
    level: 3,
    description: "Указание на файл",
    promptInstruction: "Третий запрос помощи. Назови конкретный файл и функцию/блок (например, 'Файл src/App.tsx, функция handleClick'). Опиши, что именно там не так."
  },
  {
    level: 4,
    description: "Проблемный кусок",
    promptInstruction: "Четвертый запрос. Покажи проблемный фрагмент кода (SEARCH) и объясни, почему он не работает."
  },
  {
    level: 5,
    description: "Готовое решение",
    promptInstruction: "Пользователь сдался. Выдай готовое решение (REPLACE) с кратким объяснением."
  }
];

/**
 * Уровни и лимит попыток — единый источник правды: их читают и промпт
 * наставника (`tutor-logic`), и репозиторий плана (поле `hintLevel` шага).
 */
export const MAX_HINT_LEVEL = HINT_LEVELS.length;

/** Сколько попыток до смены формулировки шага. */
export const FREE_ATTEMPTS = 3;
