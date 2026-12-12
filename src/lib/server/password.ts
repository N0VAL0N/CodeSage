import { promisify } from 'node:util';
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';

/**
 * Хэширование паролей: scrypt из стандартной библиотеки Node.
 *
 * Почему не новый пакет: bcrypt/argon2 тянут нативные сборки, а на Vercel это
 * лишний риск. scrypt встроен, поддерживает параметры и признан подходящим для
 * паролей. Формат хранения — `scrypt$<salt>$<hash>`: соль в открытом виде, хэш
 * в hex, поэтому при смене параметров старые записи можно распознать по префиксу.
 *
 * Модуль серверный: `node:crypto` не должен попадать в клиентский бандл.
 */

const SCRYPT_KEYLEN = 64;
const SALT_BYTES = 16;
const PREFIX = 'scrypt';

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: string,
  keylen: number,
) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES).toString('hex');
  const derived = await scrypt(password, salt, SCRYPT_KEYLEN);
  return `${PREFIX}$${salt}$${derived.toString('hex')}`;
}

/** Постоянное время сравнения: длина и содержимое не должны утекать по таймингу. */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;

  const [prefix, salt, digest] = stored.split('$');
  if (prefix !== PREFIX || !salt || !digest) return false;

  const expected = Buffer.from(digest, 'hex');
  if (expected.length !== SCRYPT_KEYLEN) return false;

  const derived = await scrypt(password, salt, SCRYPT_KEYLEN);
  return timingSafeEqual(derived, expected);
}
