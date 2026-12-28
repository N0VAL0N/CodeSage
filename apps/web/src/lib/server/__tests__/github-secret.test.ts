import { blake2b } from "blakejs";
import nacl from "tweetnacl";
import { describe, expect, it } from "vitest";

import { sealSecretValue, secretNameError, secretValueError } from "../github-secret";

/**
 * Шифрование секретов GitHub Actions проверяется без сети: ключ тот же, что
 * отдаёт GitHub (32 байта в base64), а распаковка идёт приватным ключом
 * тестовой пары — так видно, что значение запечатано, а не просто закодировано.
 */

/** Разбор sealed box так, как это делает libsodium: epk || box, nonce = BLAKE2b(epk||rpk, 24). */
function openSealed(sealedBase64: string, recipient: nacl.BoxKeyPair): Uint8Array | null {
  const sealed = new Uint8Array(Buffer.from(sealedBase64, "base64"));
  const ephemeralPublicKey = sealed.slice(0, nacl.box.publicKeyLength);
  const boxed = sealed.slice(nacl.box.publicKeyLength);

  const nonceInput = new Uint8Array(nacl.box.publicKeyLength * 2);
  nonceInput.set(ephemeralPublicKey, 0);
  nonceInput.set(recipient.publicKey, nacl.box.publicKeyLength);
  const nonce = blake2b(nonceInput, undefined, nacl.box.nonceLength);

  return nacl.box.open(boxed, nonce, ephemeralPublicKey, recipient.secretKey);
}

describe("sealSecretValue", () => {
  it("запечатанное значение открывается ключом владельца", () => {
    const keys = nacl.box.keyPair();
    const publicKey = Buffer.from(keys.publicKey).toString("base64");

    const sealed = sealSecretValue("123456:ABC-DEF", publicKey);
    const opened = openSealed(sealed, keys);

    expect(opened).not.toBeNull();
    expect(new TextDecoder().decode(opened ?? new Uint8Array())).toBe("123456:ABC-DEF");
    // Шифротекст — base64 и не содержит открытого текста.
    expect(sealed).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(sealed).not.toContain("ABC-DEF");
    // Эфемерный ключ (32 байта) + MAC (16) + открытый текст — вся длина sealed box.
    const size = Buffer.from(sealed, "base64").length;
    expect(size).toBe(nacl.box.publicKeyLength + nacl.box.overheadLength + "123456:ABC-DEF".length);
  });

  it("чужой ключ значение не открывает", () => {
    const keys = nacl.box.keyPair();
    const other = nacl.box.keyPair();
    const sealed = sealSecretValue("secret", Buffer.from(keys.publicKey).toString("base64"));

    expect(openSealed(sealed, other)).toBeNull();
  });

  it("битый ключ репозитория — ошибка, а не мусор в запросе", () => {
    expect(() => sealSecretValue("secret", "не-base64")).toThrow();
    expect(() => sealSecretValue("secret", Buffer.alloc(4).toString("base64"))).toThrow();
  });

  it("nonce — BLAKE2b с длиной 24, а не усечение 64-байтного дайджеста", () => {
    // Вектор из hashlib.blake2b(b"abc", digest_size=24): libsodium считает именно так.
    expect(Buffer.from(blake2b(new TextEncoder().encode("abc"), undefined, 24)).toString("hex")).toBe(
      "56a17e38cc371a46b12c32f18e0c61de2a84e9c2555b114e",
    );
  });
});

describe("проверка имени и значения секрета", () => {
  it("имя: заглавные латинские буквы, цифры и подчёркивание, без префикса GITHUB_", () => {
    expect(secretNameError("BOT_TOKEN")).toBeNull();
    expect(secretNameError("")).toContain("имя");
    expect(secretNameError("bot-token")).not.toBeNull();
    expect(secretNameError("GITHUB_TOKEN")).toContain("GITHUB_");
    expect(secretNameError("A".repeat(101))).not.toBeNull();
  });

  it("значение: пустое нельзя, больше 16 КБ — тоже", () => {
    expect(secretValueError("123456:ABC")).toBeNull();
    expect(secretValueError("")).not.toBeNull();
    expect(secretValueError("x".repeat(16 * 1024 + 1))).not.toBeNull();
  });
});
