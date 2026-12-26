import { describe, expect, it } from 'vitest';

import { hashPassword, verifyPassword } from '../password';

describe('hashPassword', () => {
  it('не хранит пароль в открытом виде и помечает схему', async () => {
    const hash = await hashPassword('secret-pass-123');

    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(hash).not.toContain('secret-pass-123');
    expect(hash.split('$')).toHaveLength(3);
  });

  it('два хэша одного пароля разные — соль случайна', async () => {
    const first = await hashPassword('secret-pass-123');
    const second = await hashPassword('secret-pass-123');

    expect(first).not.toBe(second);
  });
});

describe('verifyPassword', () => {
  it('принимает верный пароль', async () => {
    const hash = await hashPassword('secret-pass-123');
    await expect(verifyPassword('secret-pass-123', hash)).resolves.toBe(true);
  });

  it('отказывает на неверном пароле', async () => {
    const hash = await hashPassword('secret-pass-123');
    await expect(verifyPassword('secret-pass-124', hash)).resolves.toBe(false);
  });

  it('отказывает без хэша и на битом формате', async () => {
    await expect(verifyPassword('secret-pass-123', null)).resolves.toBe(false);
    await expect(verifyPassword('secret-pass-123', 'bcrypt$salt$hash')).resolves.toBe(false);
    await expect(verifyPassword('secret-pass-123', 'scrypt$salt$abc')).resolves.toBe(false);
  });
});
