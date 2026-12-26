import { canGenerateTasks } from '../billing/plan';
import { dayStamp, nextResetAt, type BudgetPlan } from '../core/agent/budget';
import { getKv, type KvStore } from './kv';

/**
 * Дневной лимит генераций задач для личной практики.
 *
 * Генератор задач ограничен количеством, а не токенами. Личная практика
 * включена в тарифы Pro и Team (`canGenerateTasks`): они безлимитны, а
 * Free/Standard получают отказ до вызова модели. Счётчик Free оставлен для
 * совместимости с уже сохранёнными состояниями и тестами, но новый UI его не
 * показывает. Счётчик живёт в KV по тем же правилам, что и бюджет токенов:
 * UTC-сутки, ключ на пользователя, TTL до сброса с запасом.
 *
 * Резервирование идёт через `KvStore.incr` (`INCRBY` в Redis): параллельные
 * запросы не могут оба прочитать «осталось 0» и одновременно пройти лимит.
 */

export const DEFAULT_FREE_DAILY_TASKS = 3;

/** Запас по TTL: счётчик прошлых суток должен дожить до деплоя «сброса». */
const KV_SLACK_SEC = 60 * 60 * 12;

export interface TaskQuotaState {
  plan: BudgetPlan;
  /** `null` — безлимит (Pro/Team). */
  limit: number | null;
  used: number;
  /** `null` — безлимит (Pro/Team). */
  remaining: number | null;
  resetAt: number;
  unlimited: boolean;
}

export interface TaskQuotaOptions {
  plan?: BudgetPlan;
  /** Подменяемое «сейчас» — тесты не зависят от часов. */
  now?: number;
  store?: KvStore;
  /** Только для тестов: переопределить лимит Free. */
  freeLimit?: number;
}

export function freeDailyTasksLimit(): number {
  const raw = Number(process.env.FREE_DAILY_TASKS);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : DEFAULT_FREE_DAILY_TASKS;
}

export function taskQuotaKey(userId: string, plan: BudgetPlan, now: number): string {
  return `codesage:task-quota:${plan}:${dayStamp(now)}:user:${userId}`;
}

function taskQuotaTtlSec(now: number): number {
  return Math.ceil((nextResetAt(now) - now) / 1000) + KV_SLACK_SEC;
}

function resolve(options: TaskQuotaOptions) {
  const plan = options.plan ?? 'free';
  const now = options.now ?? Date.now();
  const store = options.store ?? getKv();
  const limit = canGenerateTasks(plan) ? null : (options.freeLimit ?? freeDailyTasksLimit());

  return { plan, now, store, limit };
}

function stateOf(
  plan: BudgetPlan,
  limit: number | null,
  used: number,
  now: number,
): TaskQuotaState {
  return {
    plan,
    limit,
    used,
    remaining: limit === null ? null : Math.max(limit - used, 0),
    resetAt: nextResetAt(now),
    unlimited: limit === null,
  };
}

async function readUsed(store: KvStore, key: string): Promise<number> {
  const raw = await store.get(key);
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/** Текущее состояние без изменения счётчика. */
export async function readTaskQuota(
  userId: string,
  options: TaskQuotaOptions = {},
): Promise<TaskQuotaState> {
  const { plan, now, store, limit } = resolve(options);
  if (limit === null) return stateOf(plan, null, 0, now);

  const used = await readUsed(store, taskQuotaKey(userId, plan, now));
  return stateOf(plan, limit, used, now);
}

export interface TaskQuotaReservation {
  allowed: boolean;
  state: TaskQuotaState;
}

/**
 * Резервирует одну генерацию. Резерв идёт **до** вызова модели: иначе
 * параллельные запросы успевают прочитать «осталось 3» и все пройти проверку.
 * Pro/Team не тратят счётчик и получают `allowed: true`.
 */
export async function consumeTaskQuota(
  userId: string,
  options: TaskQuotaOptions = {},
): Promise<TaskQuotaReservation> {
  const { plan, now, store, limit } = resolve(options);
  if (limit === null) return { allowed: true, state: stateOf(plan, null, 0, now) };

  const key = taskQuotaKey(userId, plan, now);
  const ttlSec = taskQuotaTtlSec(now);
  const next = await store.incr(key, 1, ttlSec);

  if (next > limit) {
    // Лишний инкремент откатываем, чтобы отказы не раздували счётчик.
    try {
      await store.incr(key, -1, ttlSec);
    } catch {
      // Счётчик всё равно истечёт по TTL; отказ пользователю уже выдан.
    }
    return { allowed: false, state: stateOf(plan, limit, limit, now) };
  }

  return { allowed: true, state: stateOf(plan, limit, next, now) };
}

/**
 * Возвращает один резерв, если генерация не дошла до пользователя.
 *
 * Резерв ставится до вызова модели, поэтому при `502`, битом JSON или пустом
 * ответе его нужно снять: иначе неудачная попытка съедает дневной лимит.
 * Токены при этом не возвращаются — провайдер уже потратил их на запрос.
 */
export async function refundTaskQuota(
  userId: string,
  options: TaskQuotaOptions = {},
): Promise<TaskQuotaState> {
  const { plan, now, store, limit } = resolve(options);
  if (limit === null) return stateOf(plan, null, 0, now);

  const key = taskQuotaKey(userId, plan, now);
  const next = await store.incr(key, -1, taskQuotaTtlSec(now));

  if (next <= 0) {
    // Нулевой счётчик не храним: иначе старый ключ живёт до TTL без пользы.
    await store.del(key);
    return stateOf(plan, limit, 0, now);
  }

  return stateOf(plan, limit, next, now);
}

export function taskQuotaExhaustedMessage(state: TaskQuotaState, now: number): string {
  const resetSeconds = Math.max(1, Math.ceil((state.resetAt - now) / 1000));
  const hours = Math.floor(resetSeconds / 3600);
  const minutes = Math.max(Math.ceil((resetSeconds % 3600) / 60), 0);
  const left = hours > 0 ? `${hours} ч ${minutes} мин` : `${minutes} мин`;

  return (
    `Дневной лимит исчерпан: ${state.limit ?? 0} задачи в сутки. ` +
    `Лимит обнулится через ${left}. Генерация задач включена в тарифы Pro и Team.`
  );
}

/**
 * KV не должен выключать генерацию: если хранилище недоступно, отдаём `null`
 * и работаем без счётчика (в лог — предупреждение), как и бюджет токенов.
 */
export async function safeReadTaskQuota(
  userId: string,
  options: TaskQuotaOptions = {},
): Promise<TaskQuotaState | null> {
  try {
    return await readTaskQuota(userId, options);
  } catch (error: unknown) {
    console.warn('[TaskQuota] Не удалось прочитать лимит задач:', error);
    return null;
  }
}

export async function safeConsumeTaskQuota(
  userId: string,
  options: TaskQuotaOptions = {},
): Promise<TaskQuotaReservation | null> {
  try {
    return await consumeTaskQuota(userId, options);
  } catch (error: unknown) {
    console.warn('[TaskQuota] Не удалось списать лимит задач:', error);
    return null;
  }
}

export async function safeRefundTaskQuota(
  userId: string,
  options: TaskQuotaOptions = {},
): Promise<TaskQuotaState | null> {
  try {
    return await refundTaskQuota(userId, options);
  } catch (error: unknown) {
    console.warn('[TaskQuota] Не удалось вернуть лимит задач:', error);
    return null;
  }
}
