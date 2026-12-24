import {
  DEFAULT_BUDGET_LIMITS,
  budgetState,
  dayStamp,
  formatBudget,
  formatBudgetReset,
  nextResetAt,
  type BudgetLimits,
  type BudgetPlan,
  type BudgetState,
} from '../core/agent/budget';
import { getKv, type KvStore } from './kv';

/**
 * Дневной бюджет токенов на клиента (KV) для агента и наставника.
 *
 * Генератор задач (`/api/lessons/generate`) этот счётчик не тратит: личная
 * практика ограничена тарифом `generator`, а не токенами.
 *
 * Счётчик живёт в Redis, потому что «сколько потрачено за сутки» нельзя держать
 * в памяти инстанса: запросы раскидываются по разным лямбдам. Без Redis (dev,
 * тесты) работает тот же код на Map: цифры будут «на инстанс», но интерфейс и
 * отказы ведут себя одинаково.
 *
 * Лимиты читаются из env (`FREE_DAILY_TOKENS`, `PRO_DAILY_TOKENS`), чтобы
 * менять экономику без выкладки. Сейчас норма одна на все тарифы — 100k в сутки.
 * Ключ: `user:<id>` для вошедших, `ip:<адрес>` для гостей. Тариф берётся из
 * `users.plan`, то есть «сколько кому дано» решает БД, а не клиент.
 */

/** План по умолчанию: пока нет входа, все — гости. */
export const DEFAULT_PLAN: BudgetPlan = 'free';

/** Запас по TTL: счётчик прошлых суток должен дожить до деплоя «сброса». */
const KV_SLACK_SEC = 60 * 60 * 12;

/** Лимиты суток: env переопределяет значения по умолчанию. */
export function planLimits(): BudgetLimits {
  return {
    free: readLimit('FREE_DAILY_TOKENS', DEFAULT_BUDGET_LIMITS.free),
    pro: readLimit('PRO_DAILY_TOKENS', DEFAULT_BUDGET_LIMITS.pro),
    // Generator — отдельная возможность, а не отдельная экономика токенов.
    generator: readLimit('GENERATOR_DAILY_TOKENS', DEFAULT_BUDGET_LIMITS.generator),
  };
}

function readLimit(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : fallback;
}

/** Ключ счётчика: план + сутки + клиент. Новая дата — новый ключ, старый истечёт сам. */
export function budgetKey(clientKey: string, plan: BudgetPlan, now: number): string {
  return `codesage:budget:${plan}:${dayStamp(now)}:${clientKey}`;
}

/** Сколько живёт счётчик: до сброса плюс запас. */
export function budgetTtlSec(now: number): number {
  return Math.ceil((nextResetAt(now) - now) / 1000) + KV_SLACK_SEC;
}

export interface BudgetOptions {
  plan?: BudgetPlan;
  /** Подменяемое «сейчас» — тесты не зависят от часов. */
  now?: number;
  store?: KvStore;
  limits?: BudgetLimits;
}

function resolve(options: BudgetOptions) {
  const plan = options.plan ?? DEFAULT_PLAN;
  const now = options.now ?? Date.now();
  const store = options.store ?? getKv();
  const limit = (options.limits ?? planLimits())[plan];

  return { plan, now, store, limit };
}

async function readUsed(store: KvStore, key: string): Promise<number> {
  const raw = await store.get(key);
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/** Текущее состояние без изменения счётчика. */
export async function readBudget(
  clientKey: string,
  options: BudgetOptions = {},
): Promise<BudgetState> {
  const { plan, now, store, limit } = resolve(options);
  const used = await readUsed(store, budgetKey(clientKey, plan, now));

  return budgetState(plan, limit, used, now);
}

/**
 * Списывает фактический расход запроса и возвращает новое состояние.
 *
 * В Redis это атомарный `INCRBY` через `KvStore.incr`: параллельные запросы не
 * затирают списания друг друга. Для денежного биллинга по-прежнему нужен
 * отдельный учёт с идемпотентностью на уровне платежа — это счётчик квоты.
 */
export async function chargeBudget(
  clientKey: string,
  tokens: number,
  options: BudgetOptions = {},
): Promise<BudgetState> {
  const { plan, now, store, limit } = resolve(options);
  const key = budgetKey(clientKey, plan, now);
  const delta = Math.max(0, Math.round(Number(tokens) || 0));

  if (delta === 0) {
    const used = await readUsed(store, key);
    return budgetState(plan, limit, used, now);
  }

  const next = await store.incr(key, delta, budgetTtlSec(now));

  return budgetState(plan, limit, next, now);
}

/** Текст отказа — один и тот же у агента и у наставника. */
export function budgetExhaustedMessage(state: BudgetState, now: number): string {
  return (
    `Дневной лимит токенов исчерпан: осталось ${formatBudget(state)}. ` +
    `Квота обнулится через ${formatBudgetReset(state, now)} — до этого работают файлы, сборка и предпросмотр. ` +
    'В лимит идут только новые токены: попадания в кэш не считаются.'
  );
}

/**
 * Бюджет не должен ломать продукт: если KV недоступен, отдаём `null`
 * (в лог — предупреждение) и работаем без квоты. Иначе падение Redis выключило
 * бы и чат, и агента.
 */
export async function safeReadBudget(
  clientKey: string,
  options: BudgetOptions = {},
): Promise<BudgetState | null> {
  try {
    return await readBudget(clientKey, options);
  } catch (error: unknown) {
    console.warn('[Budget] Не удалось прочитать квоту:', error);
    return null;
  }
}

export async function safeChargeBudget(
  clientKey: string,
  tokens: number,
  options: BudgetOptions = {},
): Promise<BudgetState | null> {
  try {
    return await chargeBudget(clientKey, tokens, options);
  } catch (error: unknown) {
    console.warn('[Budget] Не удалось списать токены:', error);
    return null;
  }
}
