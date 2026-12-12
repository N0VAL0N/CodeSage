/**
 * Юнит-экономика раунда: цены провайдера в юанях → рубли с наценкой.
 *
 * Зачем отдельно от `src/lib/client/usage.ts`: там валюта модели (USD-прайс из
 * презентации) и она нужна интерфейсу, чтобы показать «сколько стоит запрос».
 * Здесь — деньги бизнеса: закупка в юанях, курс, наценка. Две разные задачи,
 * поэтому две разные константы; сводить их в одну нельзя, курсы живут отдельно.
 *
 * ВНИМАНИЕ, проверить перед публикацией цен:
 *   1. `RUB_PER_YUAN = 19.5` — это НЕ биржевой курс (он ≈ 11–12 ₽). Если 19.5 —
 *      курс с наценкой, то `MARKUP` ниже учитывает её второй раз.
 *   2. Окна peak/off-peak записаны по UTC; у DeepSeek off-peak — 16:30–00:30 UTC.
 *      Сверьте интервалы с актуальным прайсом, прежде чем считать по ним маржу.
 */

export const PRICES_YUAN = {
  offPeak: { cacheHit: 0.02, cacheMiss: 1, output: 4 },
  peak: { cacheHit: 0.04, cacheMiss: 2, output: 8 },
};

/** Курс закупки (₽ за 1 ¥) — бизнес-константа, не рыночная. */
export const RUB_PER_YUAN = 19.5;

/** Наценка поверх закупки: 3× — целевая маржа подписки. */
export const MARKUP = 3.0;

/** Пик по прайсу провайдера. Выходные — всегда off-peak. */
export function isPeakTime(date: Date = new Date()): boolean {
  const day = date.getUTCDay(); // 0 = Вс, 6 = Сб
  if (day === 0 || day === 6) return false; // Выходные всегда Off-peak

  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const time = hours * 60 + minutes;

  // Peak: 01:00–04:00 и 06:00–10:00 UTC
  if (time >= 60 && time < 240) return true;
  if (time >= 360 && time < 600) return true;

  return false;
}

/**
 * Стоимость одного раунда в рублях.
 *
 * `date` подставляется в тестах: без него функция зависит от часов, и проверять
 * пик/не-пик было бы невозможно.
 */
export function calculateRoundCost(
  cacheHitTokens: number,
  cacheMissTokens: number,
  outputTokens: number,
  date: Date = new Date(),
): number {
  const prices = isPeakTime(date) ? PRICES_YUAN.peak : PRICES_YUAN.offPeak;

  const costYuan =
    (Math.max(cacheHitTokens, 0) / 1_000_000) * prices.cacheHit +
    (Math.max(cacheMissTokens, 0) / 1_000_000) * prices.cacheMiss +
    (Math.max(outputTokens, 0) / 1_000_000) * prices.output;

  return costYuan * RUB_PER_YUAN * MARKUP;
}
