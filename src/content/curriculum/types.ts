/**
 * Маршрут обучения как данные.
 *
 * Один маршрут = тема → юниты → шаги. Шаг — это запись в репозитории, а не
 * ответ модели: чем шаг закрывается (`check`) и сколько он даёт XP (`xp`)
 * решает контент. LLM может только переставить шаги под проект, но не
 * придумать новый маршрут с нуля.
 */

export type CurriculumStepType = "read" | "debug" | "refactor";

/** Чем шаг закрывается: руками, тестами в песочнице или предпросмотром. */
export type CurriculumCheck = "manual" | "tests" | "preview";

export interface CurriculumStep {
  /** Стабильный id внутри юнита: по нему считается прогресс и XP. */
  id: string;
  /** Порядковый номер внутри юнита. */
  seq: number;
  title: string;
  instruction: string;
  type: CurriculumStepType;
  check: CurriculumCheck;
  xp: number;
}

export interface CurriculumUnit {
  id: string;
  title: string;
  summary: string;
  /** Порядок прохождения: 1 — первый юнит, дальше по возрастанию. */
  level: number;
  steps: CurriculumStep[];
}

export interface CurriculumTrack {
  id: string;
  title: string;
  summary: string;
  units: CurriculumUnit[];
}
