import { debugJavascriptUnits } from "./units";
import type { CurriculumStep, CurriculumTrack, CurriculumUnit } from "./types";

export type {
  CurriculumCheck,
  CurriculumStep,
  CurriculumStepType,
  CurriculumTrack,
  CurriculumUnit,
} from "./types";

/** Маршруты лежат в репозитории: одна тема — один и тот же план без LLM. */
export const curriculum: CurriculumTrack[] = [
  {
    id: "debug-javascript",
    title: "Отладка JavaScript в чужом проекте",
    summary:
      "Пять юнитов от чтения незнакомого кода до зелёного прогона тестов: асинхронность, запросы, состояние.",
    units: debugJavascriptUnits,
  },
];

export const DEFAULT_TRACK_ID = "debug-javascript";

/** Ключ прогресса: по нему XP не начисляется дважды после перезагрузки. */
export function stepKey(unitId: string, stepId: string): string {
  return `${unitId}/${stepId}`;
}

export function getTrack(trackId: string = DEFAULT_TRACK_ID): CurriculumTrack {
  return curriculum.find((track) => track.id === trackId) ?? curriculum[0];
}

export function getUnit(unitId: string, trackId?: string): CurriculumUnit | undefined {
  return getTrack(trackId).units.find((unit) => unit.id === unitId);
}

/** Юниты в порядке прохождения: level, затем порядок в контенте. */
export function unitsInOrder(trackId?: string): CurriculumUnit[] {
  return [...getTrack(trackId).units].sort((a, b) => a.level - b.level);
}

export function firstUnit(trackId?: string): CurriculumUnit {
  return unitsInOrder(trackId)[0];
}

export function unitSteps(unitId: string, trackId?: string): CurriculumStep[] {
  const unit = getUnit(unitId, trackId);
  return unit ? [...unit.steps].sort((a, b) => a.seq - b.seq) : [];
}

export function totalSteps(trackId?: string): number {
  return getTrack(trackId).units.reduce((total, unit) => total + unit.steps.length, 0);
}

export function totalXp(trackId?: string): number {
  return getTrack(trackId).units.reduce(
    (total, unit) => total + unit.steps.reduce((sum, step) => sum + step.xp, 0),
    0,
  );
}
