import { describe, expect, it } from 'vitest';

import { MARKUP, RUB_PER_YUAN, calculateRoundCost, isPeakTime } from '../pricing';

/**
 * Тесты держат формулу, а не бизнес-решение: если курс или наценку поменяют,
 * тест придётся обновить осознанно — это и есть цель.
 */
const ONE_MILLION = 1_000_000;

/** Суббота: по прайсу всегда off-peak, независимо от часа. */
const SATURDAY_NOON = new Date('2026-12-12T12:00:00Z');
/** Вторник, 02:00 UTC — попадает в «peak» из констант. */
const TUESDAY_NIGHT = new Date('2026-12-15T02:00:00Z');
/** Вторник, 12:00 UTC — вне обоих окон. */
const TUESDAY_NOON = new Date('2026-12-15T12:00:00Z');

describe('isPeakTime', () => {
  it('выходные всегда off-peak', () => {
    expect(isPeakTime(SATURDAY_NOON)).toBe(false);
    expect(isPeakTime(new Date('2026-12-13T02:00:00Z'))).toBe(false);
  });

  it('в будни окна из констант — peak', () => {
    expect(isPeakTime(TUESDAY_NIGHT)).toBe(true);
    expect(isPeakTime(new Date('2026-12-15T07:00:00Z'))).toBe(true);
  });

  it('день буднего дня — не peak', () => {
    expect(isPeakTime(TUESDAY_NOON)).toBe(false);
  });
});

describe('calculateRoundCost', () => {
  it('off-peak считает по младшему прайсу с курсом и наценкой', () => {
    const cost = calculateRoundCost(ONE_MILLION, ONE_MILLION, ONE_MILLION, SATURDAY_NOON);

    expect(cost).toBeCloseTo((0.02 + 1 + 4) * RUB_PER_YUAN * MARKUP, 6);
  });

  it('peak считает по старшему прайсу', () => {
    const cost = calculateRoundCost(ONE_MILLION, ONE_MILLION, ONE_MILLION, TUESDAY_NIGHT);

    expect(cost).toBeCloseTo((0.04 + 2 + 8) * RUB_PER_YUAN * MARKUP, 6);
  });

  it('нулевой и отрицательный расход не дают денег', () => {
    expect(calculateRoundCost(0, 0, 0, SATURDAY_NOON)).toBe(0);
    expect(calculateRoundCost(-1_000, -1_000, -1_000, SATURDAY_NOON)).toBe(0);
  });

  it('типичный раунд (14k промахов, 2k ответа) стоит меньше рубля', () => {
    const cost = calculateRoundCost(0, 14_000, 2_000, SATURDAY_NOON);

    // (14k × 1¥ + 2k × 4¥) / 1M × 19.5 ₽ × 1.8 ≈ 0.77 ₽
    expect(cost).toBeCloseTo(0.7722, 4);
  });
});
