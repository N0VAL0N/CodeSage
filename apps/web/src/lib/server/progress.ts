import { eq } from "drizzle-orm";

import { getDb } from "@/db";
import { learningProgress } from "@/db/schema";
import {
  EMPTY_PROGRESS,
  mergeProgress,
  registerStep,
  type LearningProgress,
} from "@/lib/core/plan/progress";

/**
 * Прогресс ученика в Postgres.
 *
 * Пока пользователь не вошёл, прогресс живёт в localStorage; после входа он
 * синхронизируется с этой таблицей, и один и тот же аккаунт видит XP и стрик с
 * любого устройства. Запись идёт целиком (read → register/merge → upsert):
 * строки в таблице маленькие, а `neon-http` не умеет транзакции.
 */

/** Сколько ключей шагов храним: маршрут около 100, запас на несколько треков. */
export const MAX_COMPLETED_KEYS = 500;

const MAX_XP = 10_000_000;
const MAX_STREAK = 3_650;
/** Ключ шага — `unitId/stepId` или `null` у шагов от модели. */
const MAX_KEY_CHARS = 120;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** JSON-массив из БД: мусор и слишком длинные строки не должны ломать ответ. */
export function parseStoredKeys(raw: unknown): string[] {
  if (typeof raw !== "string" || raw.length === 0) return [];

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter(
        (key): key is string =>
          typeof key === "string" && key.length > 0 && key.length <= MAX_KEY_CHARS,
      )
      .slice(-MAX_COMPLETED_KEYS);
  } catch {
    return [];
  }
}

/**
 * Приводит присланный клиентом прогресс к безопасному виду.
 * Клиент — не источник правды в деньгах, но здесь считаются только XP и
 * строковые ключи, поэтому достаточно границ и размеров.
 */
export function normalizeProgress(input: unknown): LearningProgress {
  const source =
    typeof input === "object" && input !== null ? (input as Partial<LearningProgress>) : {};

  const xp = Number(source.xp);
  const streakDays = Number(source.streakDays);
  const day =
    typeof source.lastActiveDay === "string" && DAY_PATTERN.test(source.lastActiveDay)
      ? source.lastActiveDay
      : null;

  const keys = Array.isArray(source.completedKeys)
    ? source.completedKeys.filter(
        (key): key is string =>
          typeof key === "string" && key.length > 0 && key.length <= MAX_KEY_CHARS,
      )
    : [];

  return {
    xp: Number.isFinite(xp) && xp > 0 ? Math.min(Math.round(xp), MAX_XP) : 0,
    completedKeys: [...new Set(keys)].slice(-MAX_COMPLETED_KEYS),
    streakDays:
      Number.isFinite(streakDays) && streakDays > 0
        ? Math.min(Math.round(streakDays), MAX_STREAK)
        : 0,
    lastActiveDay: day,
  };
}

/** Снимок из БД; `null` — прогресса ещё нет (новый аккаунт). */
export async function readProgress(userId: string): Promise<LearningProgress | null> {
  const db = getDb();
  const row = await db.query.learningProgress.findFirst({
    where: eq(learningProgress.userId, userId),
  });

  if (!row) return null;

  return normalizeProgress({
    xp: row.xp,
    completedKeys: parseStoredKeys(row.completedKeys),
    streakDays: row.streakDays,
    lastActiveDay: row.lastActiveDay,
  });
}

export async function saveProgress(userId: string, progress: LearningProgress): Promise<void> {
  const db = getDb();
  const values = {
    userId,
    xp: progress.xp,
    completedKeys: JSON.stringify(progress.completedKeys),
    streakDays: progress.streakDays,
    lastActiveDay: progress.lastActiveDay,
    updatedAt: new Date(),
  };

  await db.insert(learningProgress).values(values).onConflictDoUpdate({
    target: learningProgress.userId,
    set: {
      xp: values.xp,
      completedKeys: values.completedKeys,
      streakDays: values.streakDays,
      lastActiveDay: values.lastActiveDay,
      updatedAt: values.updatedAt,
    },
  });
}

/** Закрывает шаг на сервере: тот же `registerStep`, что и в localStorage. */
export async function recordStep(
  userId: string,
  step: { key?: string | null; xp?: number | null },
): Promise<LearningProgress> {
  const current = (await readProgress(userId)) ?? EMPTY_PROGRESS;
  const next = registerStep(current, step);
  await saveProgress(userId, next);
  return next;
}

/** Сливает локальный снимок с серверным: переход гость → аккаунт не теряет шаги. */
export async function mergeAndSave(
  userId: string,
  incoming: unknown,
): Promise<LearningProgress> {
  const current = (await readProgress(userId)) ?? EMPTY_PROGRESS;
  const merged = mergeProgress(current, normalizeProgress(incoming));
  await saveProgress(userId, merged);
  return merged;
}
