/**
 * Коды активации: личные ключи ученика и ключи лицензий.
 *
 * Два разных формата, потому что это разные покупки:
 *   `CODESAGE-XXXX-XXXX`     — место в лицензии (ученик забирает по нему тариф и класс);
 *   `CODESAGE-LIC-XXXX-XXXX-XXXX` — лицензия преподавателя/ВУЗа/компании (после оплаты).
 *
 * Алфавит без похожих символов (нет `0/O` и `1/I`): код диктуют вслух и переписывают
 * с экрана, поэтому «ноль или O» — ежедневная проблема, а не теория. Уникальность
 * обеспечивает БД (unique-индексы), локальная проверка в скрипте — только удобство.
 *
 * Модуль чистый: генератор случайности подменяется в тестах, `crypto` берётся из
 * глобали (Node 22 и браузеры его имеют), поэтому файл годится и серверу, и скрипту.
 */

/** Генератор случайных чисел: в тестах — детерминированный, на практике — `crypto`. */
export type RandomInt = (maxExclusive: number) => number;

/** Алфавит без `0`, `O`, `1`, `I`: 32 символа, 5 бит на символ. */
export const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const SEAT_KEY_PREFIX = 'CODESAGE';
export const LICENSE_KEY_PREFIX = 'CODESAGE-LIC';

/** Длина одной группы символов в коде. */
export const KEY_GROUP_LENGTH = 4;

/** Групп в личном ключе ученика (8 значащих символов). */
export const SEAT_KEY_GROUPS = 2;
/** Групп в ключе лицензии (12 значащих символов: лицензия дороже места). */
export const LICENSE_KEY_GROUPS = 3;

function defaultRandom(maxExclusive: number): number {
  const size = Math.max(1, Math.floor(maxExclusive));
  const source = typeof globalThis.crypto?.getRandomValues === 'function' ? globalThis.crypto : null;

  if (source && size <= 0x1_0000_0000) {
    // Отбрасываем хвост, чтобы распределение осталось равномерным.
    const limit = Math.floor(0x1_0000_0000 / size) * size;
    const buffer = new Uint32Array(1);
    let value = 0;

    do {
      source.getRandomValues(buffer);
      value = buffer[0];
    } while (value >= limit);

    return value % size;
  }

  return Math.floor(Math.random() * size);
}

function randomGroups(random: RandomInt, groups: number): string[] {
  const parts: string[] = [];

  for (let group = 0; group < groups; group += 1) {
    let part = '';

    for (let index = 0; index < KEY_GROUP_LENGTH; index += 1) {
      const position = Math.min(
        Math.max(Math.floor(random(KEY_ALPHABET.length)), 0),
        KEY_ALPHABET.length - 1,
      );
      part += KEY_ALPHABET[position];
    }

    parts.push(part);
  }

  return parts;
}

/** Личный ключ ученика: `CODESAGE-AB12-CD34`. */
export function generateKeyCode(random: RandomInt = defaultRandom): string {
  return [SEAT_KEY_PREFIX, ...randomGroups(random, SEAT_KEY_GROUPS)].join('-');
}

/** Ключ лицензии после оплаты: `CODESAGE-LIC-AB12-CD34-EF56`. */
export function generateLicenseCode(random: RandomInt = defaultRandom): string {
  return [LICENSE_KEY_PREFIX, ...randomGroups(random, LICENSE_KEY_GROUPS)].join('-');
}

/**
 * Код из формы: без пробелов и в верхнем регистре. Дефисы сохраняем — по ним
 * человек глазами проверяет, что скопировал код целиком.
 */
export function normalizeActivationCode(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

/** `CODESAGE-LIC-…` — ключ лицензии, остальное считаем ключом места/токеном. */
export function isLicenseCode(code: string): boolean {
  return normalizeActivationCode(code).startsWith(`${LICENSE_KEY_PREFIX}-`);
}
