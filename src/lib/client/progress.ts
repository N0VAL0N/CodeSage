import type { LearningProgress } from "@/lib/core/plan/progress";
import { EMPTY_PROGRESS, registerStep } from "@/lib/core/plan/progress";

/**
 * Накопленный прогресс ученика: XP, уровень, стрик, закрытые шаги маршрута.
 *
 * Пока пользователь без аккаунта, прогресс живёт в localStorage — тот же
 * шаблон, что и у сессии проекта: снимок для useSyncExternalStore, стабильная
 * ссылка, подписка на изменения из других вкладок. После входа (блок 24)
 * этот стор станет кэшем поверх записи в БД класса.
 */

const STORAGE_KEY = "codesage:learning-progress";

let cachedRaw: string | null | undefined;
let cachedProgress: LearningProgress = EMPTY_PROGRESS;
const listeners = new Set<() => void>();

function emitChange(): void {
  for (const listener of listeners) listener();
}

function parseProgress(raw: string | null): LearningProgress {
  if (!raw) return EMPTY_PROGRESS;

  try {
    const parsed = JSON.parse(raw) as Partial<LearningProgress>;

    return {
      xp: typeof parsed.xp === "number" && parsed.xp > 0 ? parsed.xp : 0,
      completedKeys: Array.isArray(parsed.completedKeys)
        ? parsed.completedKeys.filter((key): key is string => typeof key === "string")
        : [],
      streakDays: typeof parsed.streakDays === "number" && parsed.streakDays > 0 ? parsed.streakDays : 0,
      lastActiveDay: typeof parsed.lastActiveDay === "string" ? parsed.lastActiveDay : null,
    };
  } catch {
    return EMPTY_PROGRESS;
  }
}

export function getLearningSnapshot(): LearningProgress {
  if (typeof window === "undefined") return EMPTY_PROGRESS;

  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedProgress = parseProgress(raw);
  }

  return cachedProgress;
}

export function getServerLearningSnapshot(): LearningProgress {
  return EMPTY_PROGRESS;
}

export function subscribeLearning(listener: () => void): () => void {
  listeners.add(listener);

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== STORAGE_KEY) return;
    cachedRaw = undefined;
    listener();
  };

  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function persist(progress: LearningProgress): LearningProgress {
  if (typeof window === "undefined") return progress;

  const raw = JSON.stringify(progress);
  try {
    window.localStorage.setItem(STORAGE_KEY, raw);
  } catch {
    // Переполнение localStorage не должно блокировать закрытие шага.
  }

  cachedRaw = raw;
  cachedProgress = progress;
  emitChange();

  return progress;
}

/**
 * Записывает закрытый шаг. Ключ шага (`unitId/stepId`) защищает от двойного XP
 * после перезагрузки; шаги от модели без ключа просто добавляют XP.
 */
export function recordCompletedStep(step: { key?: string | null; xp?: number | null }): LearningProgress {
  return persist(registerStep(getLearningSnapshot(), step));
}

/** Только для тестов и сброса прогресса из UI. */
export function resetLearningProgress(): void {
  persist(EMPTY_PROGRESS);
}
