import { describe, expect, it } from 'vitest';

import { INSTITUTION_CATALOG, institutionQuote, institutionTariff } from '../catalog';
import { canCreateClasses, isActiveClassLicense, isClassCreatorKind, freeLicenseTemplate } from '../institution';

describe('institutionQuote', () => {
  it('считает итог как места × цену места и держит цену круглой', () => {
    const quote = institutionQuote('university', 30);

    expect(quote.kind).toBe('university');
    expect(quote.seats).toBe(30);
    expect(quote.perSeatRub % 10).toBe(0);
    expect(quote.totalRub).toBe(quote.perSeatRub * 30);
  });

  it('цена места убывает с объёмом пакета', () => {
    const small = institutionQuote('university', 30);
    const large = institutionQuote('university', 200);

    expect(large.perSeatRub).toBeLessThan(small.perSeatRub);
    expect(large.discount).toBeGreaterThan(small.discount);
  });

  it('меньше минимального пакета мест не продаёт', () => {
    const min = institutionTariff('university').minSeats;

    expect(institutionQuote('university', 1).seats).toBe(min);
    expect(institutionQuote('company', 0).seats).toBe(institutionTariff('company').minSeats);
    expect(institutionQuote('teacher', Number.NaN).seats).toBe(1);
  });

  it('у каждого вида каталога есть цена, места и возможности', () => {
    for (const tariff of INSTITUTION_CATALOG) {
      expect(tariff.baseSeatPriceRub).toBeGreaterThan(0);
      expect(tariff.minSeats).toBeGreaterThan(0);
      expect(tariff.features.length).toBeGreaterThan(0);
    }
  });
});

describe('isActiveClassLicense', () => {
  const now = new Date('2026-01-01T00:00:00Z');

  it('пускает активную лицензию любого вида организации', () => {
    for (const kind of ['teacher', 'university', 'company']) {
      expect(isActiveClassLicense({ kind, validUntil: '2026-06-01T00:00:00Z' }, now)).toBe(true);
    }
  });

  it('не пускает истёкшую лицензию и неизвестный вид', () => {
    expect(isActiveClassLicense({ kind: 'university', validUntil: '2025-12-31T00:00:00Z' }, now)).toBe(
      false,
    );
    expect(isActiveClassLicense({ kind: 'school', validUntil: '2026-06-01T00:00:00Z' }, now)).toBe(
      false,
    );
    expect(isActiveClassLicense({ kind: 'university', validUntil: null }, now)).toBe(false);
  });

  it('строго проверяет вид организации', () => {
    expect(isClassCreatorKind('company')).toBe(true);
    expect(isClassCreatorKind('Company')).toBe(false);
    expect(isClassCreatorKind(null)).toBe(false);
  });
});

describe('canCreateClasses', () => {
  it('классы создаёт активная лицензия организации', () => {
    for (const plan of ['free', 'standard', 'pro', 'team'] as const) {
      expect(canCreateClasses(plan, true), plan).toBe(true);
    }
  });

  it('без лицензии классы создаёт только «Тестировщик» и безлимит', () => {
    expect(canCreateClasses('tester', false)).toBe(true);
    expect(canCreateClasses('unlimited', false)).toBe(true);
    expect(canCreateClasses('free', false)).toBe(false);
    expect(canCreateClasses('standard', false)).toBe(false);
    expect(canCreateClasses('pro', false)).toBe(false);
    expect(canCreateClasses('team', false)).toBe(false);
  });
});

describe('freeLicenseTemplate', () => {
  it('«Тестировщику» и безлимиту лицензия заводится сама: мест и срока хватает', () => {
    for (const plan of ['tester', 'unlimited'] as const) {
      const template = freeLicenseTemplate(plan);

      expect(template, plan).not.toBeNull();
      expect(template?.kind).toBe('teacher');
      expect(template?.seats).toBeGreaterThan(0);
      expect(template?.months).toBeGreaterThan(12);
    }
  });

  it('ученикам из свободной лицензии приходит Pro, а не «Тестировщик»', () => {
    // Иначе флаг из env утекал бы любому, кто ввёл печатный ключ ученика.
    expect(freeLicenseTemplate('tester')?.plan).toBe('pro');
  });

  it('платным тарифам без лицензии ничего не выдаётся', () => {
    for (const plan of ['free', 'standard', 'pro', 'team'] as const) {
      expect(freeLicenseTemplate(plan), plan).toBeNull();
    }
  });
});
