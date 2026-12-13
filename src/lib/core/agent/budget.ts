/**
 * Дневной бюджет токенов для агента и наставника.
 *
 * Раньше расход стерегли раунды инструментов (3–4 на задачу): это обрезало
 * работу там, где она только началась, и ничего не говорило о деньгах. Теперь
 * шагов можно делать много, а бюджет считает «новые» токены за сутки:
 *
 *   в лимит идёт = промахи кэша + токены ответа модели
 *
 * Попадания в кэш в лимит не идут: они в 50 раз дешевле (`DEEPSEEK_PRICING`
 * в `src/lib/client/usage.ts`), иначе один и тот же файл, прочитанный десять
 * раз, съедал бы квоту. Счёт по UTC-суткам: границу все инстансы видят
 * одинаково, без сюрпризов часовых поясов.
 *
 * Модуль чистый (без сети и env): его использует и сервер, и интерфейс.
 */

/**
 * `generator` — тариф с доступом к генерации задач. По бюджету токенов он
 * приравнен к Pro, но это отдельная возможность: ни Free, ни Pro личную
 * генерацию не получают.
 */
export type BudgetPlan = 'free' | 'pro' | 'generator';

export interface BudgetLimits {
  free: number;
  pro: number;
  generator: number;
}

/**
 * Дневная норма пока одна для всех тарифов: 100k «новых» токенов — это примерно
 * 7 задач агента (≈14k на задачу) или сотня вопросов наставнику. Тарифы как
 * месячные пулы решаем отдельно; здесь цифра живёт в env (`FREE_DAILY_TOKENS`,
 * `PRO_DAILY_TOKENS`), поэтому поднимается без выкладки.
 */
export const DEFAULT_BUDGET_LIMITS: BudgetLimits = {
  free: 100_000,
  pro: 100_000,
  generator: 100_000,
};

/** Токены одного запроса в терминах клиента (`Usage`), но без обязательных полей. */
export interface TokenUsageLike {
  promptTokens: number;
  completionTokens: number;
  cacheHitTokens?: number;
  cacheMissTokens?: number;
}

export interface BudgetState {
  plan: BudgetPlan;
  /** Сколько токенов дано на сутки. */
  limit: number;
  used: number;
  remaining: number;
  /** Когда счётчик обнулится (UTC-полночь), мс. */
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

/** Ключ суток для счётчика: `2026-12-11`. */
export function dayStamp(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** Момент сброса: ближайшая UTC-полночь после `now`. */
export function nextResetAt(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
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
    resetAt: nextResetAt(now),
  };
}

export function isBudgetExhausted(state: BudgetState): boolean {
  return state.remaining <= 0;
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

/** «через 3 ч 12 мин» / «через 12 мин» — до сброса квоты. */
export function formatBudgetReset(state: BudgetState, now: number): string {
  const ms = Math.max(state.resetAt - now, 0);
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.max(Math.ceil((ms % 3_600_000) / 60_000), 0);

  if (hours <= 0 && minutes <= 0) return 'меньше минуты';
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
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}
