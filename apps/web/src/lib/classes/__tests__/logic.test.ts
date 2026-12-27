import { describe, expect, it } from 'vitest';

import {
  CLASS_NAME_MAX,
  INVITE_ALPHABET,
  KEY_LABEL_MAX,
  generateInviteCode,
  normalizeInviteCode,
  validateClassDescription,
  validateClassName,
  validateInviteCode,
  validateKeyLabel,
} from '../logic';

describe('validateClassName', () => {
  it('обрезает пробелы и схлопывает внутренние', () => {
    expect(validateClassName('  ИУ-21   вечерняя ')).toEqual({ ok: true, value: 'ИУ-21 вечерняя' });
  });

  it('отказывает на слишком коротком и слишком длинном названии', () => {
    expect(validateClassName('Я')).toMatchObject({ ok: false });
    expect(validateClassName('a'.repeat(CLASS_NAME_MAX + 1))).toMatchObject({ ok: false });
  });
});

describe('validateClassDescription', () => {
  it('пустое описание — null', () => {
    expect(validateClassDescription('   ')).toEqual({ ok: true, value: null });
  });

  it('ограничивает длину', () => {
    expect(validateClassDescription('a'.repeat(281))).toMatchObject({ ok: false });
  });
});

describe('invite-код', () => {
  it('нормализует пробелы, дефисы и регистр', () => {
    expect(normalizeInviteCode(' abcd-2345 ')).toBe('ABCD2345');
  });

  it('пускает только 8 символов из алфавита', () => {
    expect(validateInviteCode('abcd-2345')).toEqual({ ok: true, value: 'ABCD2345' });
    expect(validateInviteCode('ABCD234')).toMatchObject({ ok: false });
    // 0/O/1/I исключены намеренно: их путают при диктовке.
    expect(validateInviteCode('ABCD2340')).toMatchObject({ ok: false });
    expect(validateInviteCode('ABCD234I')).toMatchObject({ ok: false });
  });

  it('генерирует код нужной длины и без двусмысленных символов', () => {
    const code = generateInviteCode((max) => max - 1);

    expect(code).toHaveLength(8);
    expect([...code].every((char) => INVITE_ALPHABET.includes(char))).toBe(true);
    expect(code).not.toMatch(/[0O1I]/);
    expect(code).toBe(INVITE_ALPHABET[INVITE_ALPHABET.length - 1].repeat(8));
  });

  it('не выходит за границы алфавита даже на «плохом» генераторе', () => {
    const above = generateInviteCode(() => 999, 4);
    const below = generateInviteCode(() => -3, 4);

    expect(below).toBe(INVITE_ALPHABET[0].repeat(4));
    expect(above).toBe(INVITE_ALPHABET[INVITE_ALPHABET.length - 1].repeat(4));
  });
});

describe('validateKeyLabel', () => {
  it('требует имя: пустая строка и один символ отклоняются', () => {
    expect(validateKeyLabel('   ')).toMatchObject({ ok: false });
    expect(validateKeyLabel('Я')).toMatchObject({ ok: false });
  });

  it('схлопывает пробелы и ограничивает длину', () => {
    expect(validateKeyLabel('  Иванов   Илья ')).toEqual({ ok: true, value: 'Иванов Илья' });
    expect(validateKeyLabel('a'.repeat(KEY_LABEL_MAX + 1))).toMatchObject({ ok: false });
  });
});
