import { describe, expect, it } from "vitest";

import {
  KEY_ALPHABET,
  KEY_GROUP_LENGTH,
  LICENSE_KEY_GROUPS,
  LICENSE_KEY_PREFIX,
  SEAT_KEY_GROUPS,
  SEAT_KEY_PREFIX,
  generateKeyCode,
  generateLicenseCode,
  isLicenseCode,
  normalizeActivationCode,
} from "../key-code";

/** Детерминированный «рандом»: всегда первый символ алфавита. */
const first = () => 0;
/** Всегда последний символ алфавита. */
const last = (max: number) => max - 1;

describe("generateKeyCode", () => {
  it("даёт префикс CODESAGE и две группы без похожих символов", () => {
    const code = generateKeyCode(first);
    const groups = code.split("-");

    expect(groups[0]).toBe(SEAT_KEY_PREFIX);
    expect(groups).toHaveLength(SEAT_KEY_GROUPS + 1);
    expect(groups.slice(1).every((group) => group.length === KEY_GROUP_LENGTH)).toBe(true);

    const body = groups.slice(1).join("");
    expect([...body].every((char) => KEY_ALPHABET.includes(char))).toBe(true);
  });

  it("не содержит 0, O, 1 и I: код диктуют вслух", () => {
    expect(KEY_ALPHABET).not.toMatch(/[0O1I]/);
  });

  it("краевые значения генератора не ломают формат", () => {
    const min = generateKeyCode(first);
    const max = generateKeyCode(last);

    expect(min).toBe(`${SEAT_KEY_PREFIX}-AAAA-AAAA`);
    expect(max).toBe(
      `${SEAT_KEY_PREFIX}-${KEY_ALPHABET.slice(-1).repeat(KEY_GROUP_LENGTH)}-${KEY_ALPHABET.slice(-1).repeat(KEY_GROUP_LENGTH)}`,
    );
  });

  it("мусорный генератор (больше максимума и минус) зажимается в границы", () => {
    const tooBig = generateKeyCode(() => 999);
    const negative = generateKeyCode(() => -5);

    expect(tooBig).toBe(generateKeyCode(last));
    expect(negative).toBe(generateKeyCode(first));
  });
});

describe("generateLicenseCode", () => {
  it("отличается от ключа ученика префиксом и длиной", () => {
    const license = generateLicenseCode(first);

    expect(license.startsWith(`${LICENSE_KEY_PREFIX}-`)).toBe(true);
    // CODESAGE-LIC-XXXX-XXXX-XXXX: префикс из двух частей плюс три группы.
    expect(license.split("-")).toHaveLength(LICENSE_KEY_GROUPS + 2);
    expect(license).not.toBe(generateKeyCode(first));
  });
});

describe("normalizeActivationCode", () => {
  it("убирает пробелы и поднимает регистр, дефисы оставляет", () => {
    expect(normalizeActivationCode(" codesage-lic-ab12-cd34-ef56 ")).toBe("CODESAGE-LIC-AB12-CD34-EF56");
    expect(normalizeActivationCode("codesage ab12 cd34")).toBe("CODESAGEAB12CD34");
  });

  it("ключ лицензии узнаётся по префиксу", () => {
    expect(isLicenseCode("codesage-lic-ab12-cd34-ef56")).toBe(true);
    expect(isLicenseCode("CODESAGE-AB12-CD34")).toBe(false);
    expect(isLicenseCode("")).toBe(false);
  });
});
