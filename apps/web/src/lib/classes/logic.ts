import { invalid, valid, type Validation } from '../core/validation/result';

/**
 * Классы (учебные группы) — данные и правила. Без БД и без сети: сюда приходят
 * только строки из формы, отсюда уходят нормализованные значения.
 *
 * Приглашение — код на 8 символов из алфавита без похожих букв (нет 0/O и 1/I):
 * его диктуют вслух и пишут с доски, поэтому «ноль или O» — не теоретическая,
 * а ежедневная проблема.
 */

const CLASS_NAME_MIN = 2;
export const CLASS_NAME_MAX = 60;
const CLASS_DESCRIPTION_MAX = 280;

const INVITE_CODE_LENGTH = 8;
export const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export type ClassRole = 'teacher' | 'student';

/** Генератор случайных чисел: в тестах — детерминированный, на сервере — crypto. */
export type RandomInt = (maxExclusive: number) => number;

export function validateClassName(input: string): Validation<string> {
  const value = input.trim().replace(/\s+/g, ' ');

  if (value.length < CLASS_NAME_MIN) return invalid('Название класса слишком короткое.');
  if (value.length > CLASS_NAME_MAX) return invalid(`Название длиннее ${CLASS_NAME_MAX} символов.`);

  return valid(value);
}

/** Описание необязательно: пустая строка превращается в `null`, а не в «undefined». */
export function validateClassDescription(
  input: string | null | undefined,
): Validation<string | null> {
  const value = (input ?? '').trim();

  if (value.length === 0) return valid(null);
  if (value.length > CLASS_DESCRIPTION_MAX) {
    return invalid(`Описание длиннее ${CLASS_DESCRIPTION_MAX} символов.`);
  }

  return valid(value);
}

/** Имя ученика в списке личных ключей: преподаватель видит его вместо кода. */
const KEY_LABEL_MIN = 2;
export const KEY_LABEL_MAX = 80;

/**
 * Подпись личного ключа. Без имени список ключей класса превращается в набор
 * кодов, и преподаватель не понимает, кому какой отдал, — поэтому имя
 * обязательно, а не «если захочется».
 */
export function validateKeyLabel(input: string): Validation<string> {
  const value = input.trim().replace(/\s+/g, " ");

  if (value.length < KEY_LABEL_MIN) return invalid("Укажите имя ученика: оно появится в списке ключей.");
  if (value.length > KEY_LABEL_MAX) return invalid(`Имя длиннее ${KEY_LABEL_MAX} символов.`);

  return valid(value);
}

/** Пробелы и дефисы люди вставляют по привычке: «ABCD-EFGH» = «abcdefgh». */
export function normalizeInviteCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

export function validateInviteCode(input: string): Validation<string> {
  const value = normalizeInviteCode(input);

  if (value.length !== INVITE_CODE_LENGTH) {
    return invalid(`Код приглашения — ${INVITE_CODE_LENGTH} символов, например ABCD2345.`);
  }
  if ([...value].some((char) => !INVITE_ALPHABET.includes(char))) {
    return invalid('В коде есть символы, которых не бывает: проверьте раскладку.');
  }

  return valid(value);
}

export function generateInviteCode(
  randomInt: RandomInt = (max) => Math.floor(Math.random() * max),
  length: number = INVITE_CODE_LENGTH,
): string {
  let code = '';

  for (let index = 0; index < length; index += 1) {
    const position = Math.min(Math.max(Math.floor(randomInt(INVITE_ALPHABET.length)), 0), INVITE_ALPHABET.length - 1);
    code += INVITE_ALPHABET[position];
  }

  return code;
}
