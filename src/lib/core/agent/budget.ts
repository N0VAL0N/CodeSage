/**
 * Недельный бюджет токенов для агента и наставника.
 *
 * Раньше расход стерегли раунды инструментов (3–4 на задачу), затем — дневная
 * квота. Дневная не давала копить и тратить неравномерно: один активный день
 * упирался в потолок, хотя соседние дни были почти пустыми. Теперь бюджет
 * считается за ISO-неделю (понедельник 00:00 UTC — граница недели):
 *
 *   в лимит идёт = промахи кэша + токены ответа модели
 *
 * Попадания в кэш в лимит не идут: они в 50 раз дешевле (`DEEPSEEK_PRICING`
 * в `src/lib/client/usage.ts`), иначе один и тот же файл, прочитанный десять
 * раз, съедал бы квоту. Счёт по UTC: границу все инстансы видят одинаково.
 *
 * Модуль чистый (без сети и env): его использует и сервер, и интерфейс.
 */

/**
 * Тарифы квоты: Free, Standard (бывший Pro), Pro (новый верхний), Team
 * (бывший Generator), «Тестировщик» (только по токену из env
 * `CODESAGE_TESTER_TOKENS`) и внутренний безлимит. Ключи совпадают с
 * `users.plan` в БД; старые значения (`generator` и т.п.) переводятся в
 * `src/lib/billing/plan.ts`.
 */
export type BudgetPlan = 'free' | 'standard' | 'pro' | 'team' | 'tester' | 'unlimited';

export interface BudgetLimits {
  free: number;
  standard: number;
  pro: number;
  team: number;
  /** Тариф «Тестировщик»: доступ по токену из env, не продаётся в каталоге. */
  tester: number;
  /**
   * Внутренний безлимит (env `CODESAGE_UNLIMITED_USERS` или ключ
   * `plan='unlimited'`). Необязателен в тестовых наборах лимитов: если не задан,
   * берётся технический потолок `UNLIMITED_WEEKLY_TOKENS`.
   */
  unlimited?: number;
}

/**
 * Недельные нормы «новых» токенов. Цифра живёт в env
 * (`FREE_WEEKLY_TOKENS`, `STANDARD_WEEKLY_TOKENS`, `PRO_WEEKLY_TOKENS`,
 * `TEAM_WEEKLY_TOKENS`, `TESTER_WEEKLY_TOKENS`), поэтому поднимается без
 * выкладки.
 */
/**
 * Технический потолок для внутреннего безлимита. Реальные траты всё равно
 * пишутся в счётчик, но квота для `plan='unlimited'` не исчерпывается.
 */
export const UNLIMITED_WEEKLY_TOKENS = 1_000_000_000;

/**
 * Недельная норма тарифа «Тестировщик»: столько же, сколько у Team на команду,
 * но на один аккаунт — тестировщику нужно прогонять агента и генератор задач
 * без упора в квоту.
 */
export const TESTER_WEEKLY_TOKENS = 30_000_000;

export const DEFAULT_BUDGET_LIMITS: BudgetLimits = {
  free: 300_000,
  standard: 2_000_000,
  pro: 8_000_000,
  team: 30_000_000,
  tester: TESTER_WEEKLY_TOKENS,
  unlimited: UNLIMITED_WEEKLY_TOKENS,
};

/** Сколько живёт счётчик недели в KV: неделя плюс запас на деплой сброса. */
export const BUDGET_TTL_SEC = 8 * 24 * 60 * 60;

/** Доля расхода, с которой показываем мягкое предупреждение. */
export const BUDGET_WARNING_SHARE = 0.8;

/** Токены одного запроса в терминах клиента (`Usage`), но без обязательных полей. */
export interface TokenUsageLike {
  promptTokens: number;
  completionTokens: number;
  cacheHitTokens?: number;
  cacheMissTokens?: number;
}

export interface BudgetState {
  plan: BudgetPlan;
  /** Сколько токенов дано на неделю. */
  limit: number;
  used: number;
  remaining: number;
  /** Когда счётчик обнулится (понедельник 00:00 UTC), мс. */
  resetAt: number;
}

/** Сколько токенов списать: промахи кэша плюс ответ модели. */
export function billableTokens(usage: TokenUsageLike): number {
  const prompt = Number(usage.promptTokens) || 0;
  const completion = Number(usage.completionTokens) || 0;
  const hit = Math.max(Number(usage.cacheHitTokens) || 0, 0);
  // Провайдер может не прислать cache-поля: тогда «промахи» = весь вход.
  const reportedMiss = Number(usage.cacheMissTokens) || 0;
  const miss = reportedMiss > 0 ? reportedMiss : Math.max(prompt - hit, 0);

  return Math.max(Math.round(miss), 0) + Math.max(Math.round(completion), 0);
}

/** Ключ суток для счётчика задач: `2026-12-11`. */
export function dayStamp(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** ISO-неделя для ключа бюджета: `2026-W50`. */
export function isoWeekStamp(now: number): string {
  const date = new Date(now);
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = target.getUTCDay() || 7; // понедельник = 1, воскресенье = 7
  target.setUTCDate(target.getUTCDate() + 4 - day); // четверг этой недели
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Момент сброса дневного счётчика задач: ближайшая UTC-полночь после `now`. */
export function nextResetAt(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
}

/** Момент сброса недельного бюджета: следующий понедельник 00:00 UTC. */
export function nextWeekResetAt(now: number): number {
  const date = new Date(now);
  const day = date.getUTCDay(); // 0 = воскресенье, 1 = понедельник
  const daysUntilMonday = (8 - day) % 7 || 7;
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + daysUntilMonday);
}

/** Снимок бюджета: отрицательный остаток не показываем, лимит не бывает нулевым. */
export function budgetState(
  plan: BudgetPlan,
  limit: number,
  used: number,
  now: number,
): BudgetState {
  const safeLimit = Math.max(1, Math.round(limit) || 0);
  const safeUsed = Math.max(0, Math.round(used) || 0);

  return {
    plan,
    limit: safeLimit,
    used: safeUsed,
    remaining: Math.max(safeLimit - safeUsed, 0),
    resetAt: nextWeekResetAt(now),
  };
}

export function isBudgetExhausted(state: BudgetState): boolean {
  return state.remaining <= 0;
}

/** Мягкий порог: 80% недельной квоты уже израсходовано, но лимит не исчерпан. */
export function isBudgetWarning(state: BudgetState): boolean {
  return !isBudgetExhausted(state) && budgetShare(state) >= BUDGET_WARNING_SHARE;
}

/** Доля израсходованного 0..1 — для полоски в интерфейсе. */
export function budgetShare(state: BudgetState): number {
  if (state.limit <= 0) return 1;
  return Math.min(Math.max(state.used / state.limit, 0), 1);
}

/** Сколько секунд до сброса: уходит в заголовок `Retry-After`. */
export function budgetResetSeconds(state: BudgetState, now: number): number {
  return Math.max(1, Math.ceil((state.resetAt - now) / 1000));
}

/** Короткая запись числа токенов: 950 → «950», 87 200 → «87.2k», 100 000 → «100k». */
export function compactTokens(value: number): string {
  const tokens = Math.max(0, Math.round(value) || 0);
  if (tokens >= 1_000_000_000) return trimZero(tokens / 1_000_000_000, 'B');
  if (tokens >= 1_000_000) return trimZero(tokens / 1_000_000, 'M');
  if (tokens >= 1_000) return trimZero(tokens / 1_000, 'k');
  return String(tokens);
}

/** 100.0k → 100k, но 87.2k остаётся с десятой. */
function trimZero(value: number, suffix: string): string {
  return `${value.toFixed(1).replace(/\.0$/, '')}${suffix}`;
}

/** «87.2k из 100k» — как в интерфейсе, так и в тексте ошибки 429. */
export function formatBudget(state: BudgetState): string {
  return `${compactTokens(state.remaining)} из ${compactTokens(state.limit)}`;
}

/** «через 2 д 3 ч» / «через 3 ч 12 мин» / «через 12 мин» — до сброса квоты. */
export function formatBudgetReset(state: BudgetState, now: number): string {
  const ms = Math.max(state.resetAt - now, 0);
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  const minutes = Math.max(Math.ceil((ms % 3_600_000) / 60_000), 0);

  if (days <= 0 && hours <= 0 && minutes <= 0) return 'меньше минуты';
  if (days > 0) return `${days} д ${hours} ч`;
  if (hours <= 0) return `${minutes} мин`;
  return `${hours} ч ${minutes} мин`;
}

/**
 * Время сброса по местным часам («05:00») — для интерфейса.
 *
 * Относительное «через 4 ч» в рендере потребовало бы `Date.now()`, а это
 * нечистая функция: шкала обязана быть одинаковой при каждом рендере.
 */
export function formatResetClock(resetAt: number): string {
  const date = new Date(resetAt);
  const weekdays = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${weekdays[date.getDay()]}, ${day}.${month} ${hours}:${minutes}`;
}
