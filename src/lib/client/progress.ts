import type { LearningProgress } from "@/lib/core/plan/progress";
import { EMPTY_PROGRESS, mergeProgress, registerStep } from "@/lib/core/plan/progress";

/**
 * Накопленный прогресс ученика: XP, уровень, стрик, закрытые шаги маршрута.
 *
 * Прогресс всегда пишется в localStorage — это кэш и гостевой режим. После
 * входа тот же стор синхронизируется с `/api/progress`: сервер отдаёт снимок
 * из БД, клиент сливает его с локальным (`mergeProgress`) и досылает разницу,
 * чтобы закрытые до входа шаги не потерялись.
 */

const STORAGE_KEY = "codesage:learning-progress";

let cachedRaw: string | null | undefined;
let cachedProgress: LearningProgress = EMPTY_PROGRESS;
const listeners = new Set<() => void>();

/** Вошёл ли пользователь: решается первым GET на /api/progress. */
let remoteEnabled = false;
/** Гидратация одна на загрузку страницы, даже если её позвали из двух панелей. */
let hydration: Promise<void> | null = null;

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
 *
 * Если пользователь вошёл, шаг уходит на сервер — без ожидания: офлайн или
 * упавшая БД не должны блокировать обучение, localStorage уже обновлён.
 */
export function recordCompletedStep(step: { key?: string | null; xp?: number | null }): LearningProgress {
  const next = persist(registerStep(getLearningSnapshot(), step));

  if (remoteEnabled) {
    void pushStep({ key: step.key ?? null, xp: Math.max(0, step.xp ?? 0) });
  }

  return next;
}

/** Один шаг на сервер; ответ сливаем в кэш, чтобы стрик считался по UTC-дням. */
async function pushStep(step: { key: string | null; xp: number }): Promise<void> {
  try {
    const response = await fetch("/api/progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ step }),
    });
    if (!response.ok) return;

    const data = (await response.json()) as { progress?: LearningProgress };
    if (data.progress) persist(mergeProgress(getLearningSnapshot(), data.progress));
  } catch {
    // Офлайн: прогресс остался в localStorage и уйдёт на сервер при следующей синхронизации.
  }
}

/**
 * Сливает локальный прогресс с серверным. 401 — гость: остаёмся на
 * localStorage без ошибок в консоли.
 */
export async function syncLearningProgress(): Promise<LearningProgress> {
  const local = getLearningSnapshot();

  try {
    const response = await fetch("/api/progress", { cache: "no-store" });

    if (response.status === 401) {
      remoteEnabled = false;
      return local;
    }
    if (!response.ok) return local;

    const data = (await response.json()) as { progress: LearningProgress | null };
    remoteEnabled = true;

    const remote = data.progress ?? EMPTY_PROGRESS;
    const merged = mergeProgress(local, remote);
    persist(merged);

    // Локальный снимок больше серверного (шаги закрыты до входа) — досылаем.
    const remoteKeys = new Set(remote.completedKeys);
    const hasLocalOnlyKeys = merged.completedKeys.some((key) => !remoteKeys.has(key));

    if (hasLocalOnlyKeys || merged.xp > remote.xp) {
      const saved = await fetch("/api/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ progress: merged }),
      }).catch(() => null);

      if (saved?.ok) {
        const body = (await saved.json()) as { progress?: LearningProgress };
        if (body.progress) persist(mergeProgress(merged, body.progress));
      }
    }

    return getLearningSnapshot();
  } catch {
    return local;
  }
}

/** Вызывается панелями прогресса: один GET на загрузку страницы, не на рендер. */
export function hydrateLearningProgress(): void {
  if (typeof window === "undefined" || hydration) return;
  hydration = syncLearningProgress().then(() => undefined);
}

/** Только для тестов и сброса прогресса из UI. */
export function resetLearningProgress(): void {
  persist(EMPTY_PROGRESS);
}
