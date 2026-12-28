import { randomBytes } from "node:crypto";

import { blake2b } from "blakejs";
import nacl from "tweetnacl";

/**
 * Шифрование секретов GitHub Actions.
 *
 * GitHub принимает секрет только запечатанным: значение шифруется libsodium
 * sealed box публичным ключом репозитория (`GET .../actions/secrets/public-key`)
 * и уходит как base64. Ключ живёт считанные минуты, поэтому шифруем прямо перед
 * PUT и нигде не храним — ни значение, ни ключ в KV и логи не попадают.
 *
 * Модуль только серверный: открытый текст секрета не должен оказаться в
 * клиентском бандле даже транзитом.
 */

/** Имя секрета: латиница, цифры и `_`, начинается с буквы или `_`. */
const SECRET_NAME_PATTERN = /^[A-Z_][A-Z0-9_]*$/;
const SECRET_NAME_MAX = 100;
/** GitHub принимает до 48 КБ; токены и ключи столько не весят — 16 КБ с запасом. */
const SECRET_VALUE_MAX_BYTES = 16 * 1024;
/** Префикс GitHub считает зарезервированным и не даёт завести такой секрет. */
const RESERVED_PREFIX = "GITHUB_";

/** Текст отказа для имени секрета или `null`, если имя годится. */
export function secretNameError(name: string): string | null {
  if (name.length === 0) return "Укажите имя секрета (например, BOT_TOKEN).";
  if (name.length > SECRET_NAME_MAX) return "Имя секрета длиннее 100 символов.";
  if (!SECRET_NAME_PATTERN.test(name)) {
    return "Имя секрета — заглавные латинские буквы, цифры и подчёркивание (например, BOT_TOKEN).";
  }
  if (name.startsWith(RESERVED_PREFIX)) {
    return "Имена с префиксом GITHUB_ заняты GitHub: выберите другое имя.";
  }
  return null;
}

/** Текст отказа для значения секрета или `null`, если значение годится. */
export function secretValueError(value: string): string | null {
  if (value.length === 0) return "Пустое значение секрета записать нельзя.";
  const bytes = new TextEncoder().encode(value).length;
  if (bytes > SECRET_VALUE_MAX_BYTES) {
    return "Значение секрета больше 16 КБ: токены и ключи столько не весят.";
  }
  return null;
}

function decodeBase64(input: string): Uint8Array | null {
  try {
    const binary = atob(input);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    // Битый ключ — ошибка вызывающего, а не тихий мусор в шифротексте.
    return null;
  }
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Nonce отправителя для sealed box: `BLAKE2b(ephemeralPublicKey || recipientPublicKey)`
 * с длиной дайджеста 24 байта — ровно так его выводит libsodium (`crypto_box_seal`
 * → `crypto_generichash`). Важно: это BLAKE2b с параметром длины 24, а не
 * усечение 64-байтного дайджеста — поэтому `blake2b(..., 24)`, а не `blake2b512`.
 */
function sealNonce(ephemeralPublicKey: Uint8Array, recipientPublicKey: Uint8Array): Uint8Array {
  const input = new Uint8Array(ephemeralPublicKey.length + recipientPublicKey.length);
  input.set(ephemeralPublicKey, 0);
  input.set(recipientPublicKey, ephemeralPublicKey.length);
  return blake2b(input, undefined, nacl.box.nonceLength);
}

/**
 * Запечатывает значение публичным ключом репозитория (libsodium `crypto_box_seal`);
 * результат — base64 от `efemeralKey || box`, как ждёт GitHub.
 *
 * В `tweetnacl` sealed box нет, поэтому собираем его из примитивов:
 * эфемерная пара ключей + `nacl.box` (Curve25519-XSalsa20-Poly1305, MAC впереди).
 */
export function sealSecretValue(value: string, publicKeyBase64: string): string {
  const recipientKey = decodeBase64(publicKeyBase64);
  if (!recipientKey || recipientKey.length !== nacl.box.publicKeyLength) {
    throw new Error("GitHub вернул некорректный публичный ключ для шифрования секрета.");
  }

  const ephemeral = nacl.box.keyPair.fromSecretKey(randomBytes(nacl.box.secretKeyLength));
  const nonce = sealNonce(ephemeral.publicKey, recipientKey);
  const boxed = nacl.box(new TextEncoder().encode(value), nonce, recipientKey, ephemeral.secretKey);

  const sealed = new Uint8Array(ephemeral.publicKey.length + boxed.length);
  sealed.set(ephemeral.publicKey, 0);
  sealed.set(boxed, ephemeral.publicKey.length);
  return encodeBase64(sealed);
}
