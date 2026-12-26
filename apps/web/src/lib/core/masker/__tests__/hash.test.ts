import { describe, it, expect } from 'vitest';
import { sha256Hex } from '../hash';

describe('sha256Hex', () => {
  it('хеширует пустую строку', () => {
    expect(sha256Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('совпадает с эталоном для "abc"', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('хеширует строку длиннее одного блока (свыше 64 байт)', () => {
    const value = 'a'.repeat(1000);
    expect(sha256Hex(value)).toBe(
      '41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3',
    );
  });

  it('различает похожие секреты и не содержит исходного текста', () => {
    const first = sha256Hex('sk-1234567890');
    const second = sha256Hex('sk-1234567891');

    expect(first).not.toBe(second);
    expect(first).toHaveLength(64);
    expect(first).toMatch(/^[a-f0-9]{64}$/);
  });
});
