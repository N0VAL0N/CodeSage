import { describe, it, expect } from 'vitest';
import { parseSource } from '../../parser/parser';
import { maskSource } from '../masker';
import { shannonEntropy } from '../entropy';

describe('shannonEntropy', () => {
  it('возвращает 0 для пустой строки', () => {
    expect(shannonEntropy('')).toBe(0);
  });

  it('даёт высокую энтропию для случайной строки', () => {
    const key = 'a8f5f167f44f4964e6c998dee827110c';
    expect(shannonEntropy(key)).toBeGreaterThan(3.5);
  });

  it('даёт низкую энтропию для повторяющейся строки', () => {
    expect(shannonEntropy('aaaaaaaaaaaaaaaaaaaa')).toBeLessThan(1);
  });
});

describe('maskSource', () => {
  it('маскирует API-ключ по имени переменной', () => {
    const source = `const apiKey = "sk-1234567890abcdef1234567890abcdef";`;
    const result = maskSource(parseSource('config.ts', source));

    expect(result.maskedSource).toContain('__MASKED_API_KEY__');
    expect(result.maskedSource).not.toContain('sk-1234567890');
    expect(result.items).toHaveLength(1);
    expect(result.items[0].category).toBe('api_key');
    expect(result.items[0].originalHash).toHaveLength(64); // sha256 hex
  });

  it('маскирует секрет в объекте по имени свойства', () => {
    const source = `const config = { password: "hunter2hunter2hunter2" };`;
    const result = maskSource(parseSource('config.js', source));

    expect(result.maskedSource).toContain('__MASKED_SECRET__');
    expect(result.maskedSource).not.toContain('hunter2');
  });

  it('маскирует строку с высокой энтропией без явного имени', () => {
    const source = `const x = "a8f5f167f44f4964e6c998dee827110c";`;
    const result = maskSource(parseSource('util.ts', source));

    expect(result.maskedSource).toContain('__MASKED_SECRET__');
    expect(result.items.length).toBeGreaterThanOrEqual(1);
  });

  it('маскирует телефон как PII', () => {
    const source = `const phone = "+7 999 123-45-67";`;
    const result = maskSource(parseSource('contact.ts', source));

    expect(result.maskedSource).toContain('__MASKED_PII__');
    expect(result.maskedSource).not.toContain('+7 999');
    const pii = result.items.find((i) => i.category === 'pii');
    expect(pii).toBeDefined();
  });

  it('не трогает безобидные строки', () => {
    const source = `const greeting = "hello world";`;
    const result = maskSource(parseSource('hello.ts', source));

    expect(result.maskedSource).toBe(source);
    expect(result.items).toHaveLength(0);
  });

  it('сохраняет хэш вместо сырого значения', () => {
    const source = `const apiKey = "my-super-secret-key-12345";`;
    const result = maskSource(parseSource('config.ts', source));

    expect(result.items[0].originalHash).not.toContain('my-super-secret');
    expect(result.items[0].originalHash).toMatch(/^[a-f0-9]{64}$/);
  });
});