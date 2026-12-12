import { describe, expect, it } from 'vitest';

import {
  EMAIL_MAX,
  PASSWORD_MAX,
  normalizeEmail,
  validateEmail,
  validateName,
  validatePassword,
} from '../validation';

describe('normalizeEmail', () => {
  it('убирает пробелы и приводит к нижнему регистру', () => {
    expect(normalizeEmail('  Ivan@Mail.RU ')).toBe('ivan@mail.ru');
  });
});

describe('validateEmail', () => {
  it('принимает обычную почту и нормализует её', () => {
    expect(validateEmail(' Student@Example.com ')).toEqual({
      ok: true,
      value: 'student@example.com',
    });
  });

  it('отказывает на пустой строке', () => {
    expect(validateEmail('   ')).toMatchObject({ ok: false });
  });

  it('отказывает без домена с точкой', () => {
    expect(validateEmail('ivan@mail')).toMatchObject({ ok: false });
    expect(validateEmail('ivan mail@mail.ru')).toMatchObject({ ok: false });
  });

  it('ограничивает длину', () => {
    const long = `${'a'.repeat(EMAIL_MAX)}@mail.ru`;
    expect(validateEmail(long)).toMatchObject({ ok: false });
  });
});

describe('validatePassword', () => {
  it('принимает 8 символов и больше', () => {
    expect(validatePassword('12345678')).toEqual({ ok: true, value: '12345678' });
  });

  it('отказывает на коротком пароле', () => {
    expect(validatePassword('1234567')).toMatchObject({ ok: false });
  });

  it('ограничивает длину сверху', () => {
    expect(validatePassword('a'.repeat(PASSWORD_MAX))).toMatchObject({ ok: true });
    expect(validatePassword('a'.repeat(PASSWORD_MAX + 1))).toMatchObject({ ok: false });
  });
});

describe('validateName', () => {
  it('пустое имя — null, а не пустая строка', () => {
    expect(validateName(undefined)).toEqual({ ok: true, value: null });
    expect(validateName('   ')).toEqual({ ok: true, value: null });
  });

  it('обрезает пробелы', () => {
    expect(validateName('  Аня  ')).toEqual({ ok: true, value: 'Аня' });
  });

  it('ограничивает длину', () => {
    expect(validateName('a'.repeat(81))).toMatchObject({ ok: false });
  });
});
