import {
  DEFAULT_TRACK_ID,
  getTrack,
  stepKey,
  unitsInOrder,
  type CurriculumStep,
  type CurriculumUnit,
} from '@codesage/content/curriculum';

/**
 * Прогресс ученика: XP, уровень, стрик и закрытые шаги.
 *
 * Чистые функции без хранилища: сервер считает XP по плану сессии, клиент
 * хранит накопленный прогресс в localStorage (после входа — в БД класса).
 * Один шаг даёт XP один раз: ключ шага — `unitId/stepId`.
 */

export const XP_PER_LEVEL = 120;

export interface LearningProgress {
  xp: number;
  /** Ключи закрытых шагов маршрута (`unitId/stepId`). */
  completedKeys: string[];
  streakDays: number;
  /** Последний день активности в UTC, формат `YYYY-MM-DD`. */
  lastActiveDay: string | null;
}

export const EMPTY_PROGRESS: LearningProgress = {
  xp: 0,
  completedKeys: [],
  streakDays: 0,
  lastActiveDay: null,
};

export function levelFromXp(xp: number): number {
  return 1 + Math.floor(Math.max(0, xp) / XP_PER_LEVEL);
}

/** Сколько XP набрано внутри текущего уровня. */
export function xpIntoLevel(xp: number): number {
  return Math.max(0, xp) % XP_PER_LEVEL;
}

export function xpToNextLevel(xp: number): number {
  return XP_PER_LEVEL - xpIntoLevel(xp);
}

/** День в UTC: одинаковый стрик на сервере и в браузере. */
export function dayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function dayGap(from: string | null, to: string): number {
  if (!from) return Number.POSITIVE_INFINITY;

  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return Number.POSITIVE_INFINITY;

  return Math.round((b - a) / 86_400_000);
}

/** Стрик растёт на следующий день, начинается заново после пропуска. */
export function touchStreak(progress: LearningProgress, today: string = dayKey()): LearningProgress {
  const gap = dayGap(progress.lastActiveDay, today);

  if (gap === 0) return progress;
  if (gap === 1) {
    return { ...progress, streakDays: progress.streakDays + 1, lastActiveDay: today };
  }

  return { ...progress, streakDays: 1, lastActiveDay: today };
}

/**
 * Закрывает шаг. Повторное закрытие того же ключа не даёт XP второй раз
 * (перезагрузка страницы, восстановленная сессия), но отмечает активность.
 */
export function registerStep(
  progress: LearningProgress,
  step: { key?: string | null; xp?: number | null },
  today: string = dayKey(),
): LearningProgress {
  const touched = touchStreak(progress, today);
  const key = step.key ?? null;

  if (key && touched.completedKeys.includes(key)) return touched;

  const award = Math.max(0, step.xp ?? 0);

  return {
    ...touched,
    xp: touched.xp + award,
    completedKeys: key ? [...touched.completedKeys, key] : touched.completedKeys,
  };
}

/**
 * Объединяет два снимка прогресса: локальный кэш и сервер.
 *
 * XP — максимум, ключи — объединение. Одинаковый ключ в обоих снимках не даёт
 * XP дважды, потому что XP здесь не суммируется.
 *
 * Стрик принадлежит последнему дню активности: если снимки разошлись по дате,
 * берём стрик более свежего, а не максимум. Иначе старый стрик с другого
 * устройства «воскресал» после пропуска и выглядел как непрерывная серия.
 */
export function mergeProgress(
  local: LearningProgress,
  remote: LearningProgress,
): LearningProgress {
  const lastActiveDay = laterDay(local.lastActiveDay, remote.lastActiveDay);
  const sameDay = local.lastActiveDay === remote.lastActiveDay;

  const streakDays = sameDay
    ? Math.max(local.streakDays, remote.streakDays)
    : lastActiveDay === remote.lastActiveDay
      ? remote.streakDays
      : local.streakDays;

  return {
    xp: Math.max(local.xp, remote.xp),
    completedKeys: [...new Set([...local.completedKeys, ...remote.completedKeys])],
    streakDays,
    lastActiveDay,
  };
}

function laterDay(left: string | null, right: string | null): string | null {
  // День в формате `YYYY-MM-DD` сравнивается лексикографически.
  if (!left) return right;
  if (!right) return left;
  return left >= right ? left : right;
}

/** Первый незакрытый шаг маршрута — то, что видно на дашборде. */
export function nextCurriculumStep(
  progress: LearningProgress,
  trackId: string = DEFAULT_TRACK_ID,
): { unit: CurriculumUnit; step: CurriculumStep } | null {
  for (const unit of unitsInOrder(trackId)) {
    const steps = [...unit.steps].sort((a, b) => a.seq - b.seq);
    const step = steps.find((item) => !progress.completedKeys.includes(stepKey(unit.id, item.id)));
    if (step) return { unit, step };
  }

  return null;
}

export interface RouteProgress {
  doneSteps: number;
  totalSteps: number;
  doneUnits: number;
  totalUnits: number;
}

export function routeProgress(
  progress: LearningProgress,
  trackId: string = DEFAULT_TRACK_ID,
): RouteProgress {
  const units = getTrack(trackId).units;
  let doneSteps = 0;
  let totalSteps = 0;
  let doneUnits = 0;

  for (const unit of units) {
    const closed = unit.steps.filter((step) =>
      progress.completedKeys.includes(stepKey(unit.id, step.id)),
    ).length;

    doneSteps += closed;
    totalSteps += unit.steps.length;
    if (closed === unit.steps.length) doneUnits += 1;
  }

  return { doneSteps, totalSteps, doneUnits, totalUnits: units.length };
}
