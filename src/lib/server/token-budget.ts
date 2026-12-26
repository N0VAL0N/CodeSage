import { TOKEN_TOP_UP } from '../billing/catalog';
import {
  BUDGET_TTL_SEC,
  DEFAULT_BUDGET_LIMITS,
  TESTER_WEEKLY_TOKENS,
  UNLIMITED_WEEKLY_TOKENS,
  budgetState,
  compactTokens,
  formatBudget,
  formatBudgetReset,
  isoWeekStamp,
  type BudgetLimits,
  type BudgetPlan,
  type BudgetState,
} from '../core/agent/budget';
import { getKv, type KvStore } from './kv';

/**
 * Недельный бюджет токенов на клиента (KV) для агента и наставника.
 *
 * Генератор задач (`/api/lessons/generate`) этот счётчик не тратит: личная
 * практика включается тарифом (Pro/Team), а не токенами.
 *
 * Счётчик живёт в Redis, потому что «сколько потрачено за неделю» нельзя держать
 * в памяти инстанса: запросы раскидываются по разным лямбдам. Без Redis (dev,
 * тесты) работает тот же код на Map: цифры будут «на инстанс», но интерфейс и
 * отказы ведут себя одинаково.
 *
 * Лимиты читаются из env (`FREE_WEEKLY_TOKENS`, `STANDARD_WEEKLY_TOKENS`,
 * `PRO_WEEKLY_TOKENS`, `TEAM_WEEKLY_TOKENS`, `TESTER_WEEKLY_TOKENS`), чтобы
 * менять экономику без выкладки. Ключ: `user:<id>` для вошедших, `ip:<адрес>`
 * для гостей. Тариф берётся из `users.plan`, то есть «сколько кому дано» решает
 * БД, а не клиент.
 */

/** План по умолчанию: пока нет входа, все — гости. */
export const DEFAULT_PLAN: BudgetPlan = 'free';

/** Лимиты недели: env переопределяет значения по умолчанию. */
export function planLimits(): BudgetLimits {
  return {
    free: readLimit('FREE_WEEKLY_TOKENS', DEFAULT_BUDGET_LIMITS.free),
    standard: readLimit('STANDARD_WEEKLY_TOKENS', DEFAULT_BUDGET_LIMITS.standard),
    pro: readLimit('PRO_WEEKLY_TOKENS', DEFAULT_BUDGET_LIMITS.pro),
    team: readLimit('TEAM_WEEKLY_TOKENS', DEFAULT_BUDGET_LIMITS.team),
    tester: readLimit('TESTER_WEEKLY_TOKENS', DEFAULT_BUDGET_LIMITS.tester),
    unlimited: readLimit(
      'UNLIMITED_WEEKLY_TOKENS',
      DEFAULT_BUDGET_LIMITS.unlimited ?? UNLIMITED_WEEKLY_TOKENS,
    ),
  };
}

function readLimit(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : fallback;
}

/**
 * Ключ счётчика: `week:<клиент>:<ISO-неделя>`. Новая неделя — новый ключ,
 * старый истечёт сам; тариф в ключ не входит, поэтому апгрейд не обнуляет
 * уже потраченные за неделю токены.
 */
export function budgetKey(clientKey: string, now: number): string {
  return `codesage:budget:week:${clientKey}:${isoWeekStamp(now)}`;
}

/** Сколько живёт счётчик: 8 дней, чтобы прошлая неделя пережила деплой сброса. */
export function budgetTtlSec(now?: number): number {
  void now;
  return BUDGET_TTL_SEC;
}

export interface BudgetOptions {
  plan?: BudgetPlan;
  /** Подменяемое «сейчас» — тесты не зависят от часов. */
  now?: number;
  store?: KvStore;
  limits?: BudgetLimits;
}

/** Запасной лимит, если тестовый набор `limits` не назвал тариф. */
function fallbackLimit(plan: BudgetPlan): number {
  if (plan === 'unlimited') return DEFAULT_BUDGET_LIMITS.unlimited ?? UNLIMITED_WEEKLY_TOKENS;
  if (plan === 'tester') return DEFAULT_BUDGET_LIMITS.tester ?? TESTER_WEEKLY_TOKENS;
  return 0;
}

function resolve(options: BudgetOptions) {
  const plan = options.plan ?? DEFAULT_PLAN;
  const now = options.now ?? Date.now();
  const store = options.store ?? getKv();
  const limit = (options.limits ?? planLimits())[plan] ?? fallbackLimit(plan);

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
  const used = await readUsed(store, budgetKey(clientKey, now));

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
  const key = budgetKey(clientKey, now);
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
    `Недельный лимит токенов исчерпан: осталось ${formatBudget(state)}. ` +
    `Докупите пакет +${compactTokens(TOKEN_TOP_UP.tokens)} токенов за ${TOKEN_TOP_UP.priceRub} ₽ ` +
    'или перейдите на тариф выше. ' +
    `Квота обнулится через ${formatBudgetReset(state, now)} — файлы, сборка и предпросмотр работают. ` +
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
