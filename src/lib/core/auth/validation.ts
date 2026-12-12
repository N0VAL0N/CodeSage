import { invalid, valid, type Validation } from '../validation/result';

/**
 * Правила входа как чистые функции.
 *
 * Роут не должен быть местом, где решается «почта это или нет»: правила живут
 * здесь, их проверяют тесты, а обработчик только маппит отказ в HTTP-код.
 * Форма одна и та же, поэтому ошибки показываются дословно в интерфейсе.
 */

export const EMAIL_MAX = 254;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const NAME_MAX = 80;

/** Простая, но предсказуемая проверка: домен с точкой, без пробелов и запятых. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z0-9-]{2,}$/i;

/** Почта сравнивается без регистра: `Ivan@Mail.ru` и `ivan@mail.ru` — один аккаунт. */
export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

export function validateEmail(input: string): Validation<string> {
  const value = normalizeEmail(input);

  if (value.length === 0) return invalid('Введите почту.');
  if (value.length > EMAIL_MAX) return invalid(`Почта длиннее ${EMAIL_MAX} символов.`);
  if (!EMAIL_RE.test(value)) return invalid('Похоже, в почте опечатка: нужен вид name@domain.ru.');

  return valid(value);
}

/**
 * Пароль: только длина. Сложность не навязываем — это учебный продукт, а не
 * корпоративная ИБ; защита от перебора — лимит запросов и медленный scrypt.
 */
export function validatePassword(input: string): Validation<string> {
  if (input.length < PASSWORD_MIN) return invalid(`Пароль короче ${PASSWORD_MIN} символов.`);
  if (input.length > PASSWORD_MAX) return invalid(`Пароль длиннее ${PASSWORD_MAX} символов.`);
  return valid(input);
}

/** Имя необязательно: без него в интерфейсе показываем почту. */
export function validateName(input: string | null | undefined): Validation<string | null> {
  const value = (input ?? '').trim();

  if (value.length === 0) return valid(null);
  if (value.length > NAME_MAX) return invalid(`Имя длиннее ${NAME_MAX} символов.`);

  return valid(value);
}
