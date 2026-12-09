import type { MaskCategory } from '../types';

/**
 * Имена переменных/свойств, которые почти наверняка содержат секреты.
 * Сравнение — по нижнему регистру, вхождение подстроки.
 */
export const SECRET_NAME_HINTS: Array<{ hint: string; category: MaskCategory }> = [
  { hint: 'apikey', category: 'api_key' },
  { hint: 'api_key', category: 'api_key' },
  { hint: 'secret', category: 'secret' },
  { hint: 'password', category: 'secret' },
  { hint: 'passwd', category: 'secret' },
  { hint: 'token', category: 'secret' },
  { hint: 'privatekey', category: 'secret' },
  { hint: 'private_key', category: 'secret' },
  { hint: 'accesskey', category: 'secret' },
  { hint: 'access_key', category: 'secret' },
  { hint: 'connectionstring', category: 'db_connection' },
  { hint: 'connection_string', category: 'db_connection' },
  { hint: 'database_url', category: 'db_connection' },
  { hint: 'db_url', category: 'db_connection' },
];

/**
 * Проверяет, похоже ли имя переменной на секрет.
 * Возвращает категорию или null.
 */
export function matchSecretName(name: string): MaskCategory | null {
  const lower = name.toLowerCase();
  for (const { hint, category } of SECRET_NAME_HINTS) {
    if (lower.includes(hint)) return category;
  }
  return null;
}

/**
 * PII-паттерны. Применяются только к строковым литералам.
 */
export const PII_CHECKS: Array<{ pattern: RegExp; category: MaskCategory }> = [
  {
    pattern: /^\+?\d[\d\s\-()]{9,14}\d$/,
    category: 'pii',
  },
  {
    pattern: /^\d{16}$/,
    category: 'pii',
  },
  {
    pattern: /^\d{4}[\s-]\d{4}[\s-]\d{4}[\s-]\d{4}$/,
    category: 'pii',
  },
  {
    pattern: /^\d{4}\s?\d{6}$/,
    category: 'pii',
  },
];

export function matchPii(value: string): MaskCategory | null {
  for (const { pattern, category } of PII_CHECKS) {
    if (pattern.test(value)) return category;
  }
  return null;
}