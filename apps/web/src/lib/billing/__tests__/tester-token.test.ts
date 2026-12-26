import { describe, expect, it } from 'vitest';

import { TESTER_TOKENS_ENV, isTesterToken } from '../tester-token';

describe('isTesterToken', () => {
  it('находит токен в списке через запятую без учёта регистра и пробелов', () => {
    const list = ' tester-alpha , Second-Token ';

    expect(isTesterToken('TESTER-ALPHA', list)).toBe(true);
    expect(isTesterToken('  second-token  ', list)).toBe(true);
    expect(TESTER_TOKENS_ENV).toBe('CODESAGE_TESTER_TOKENS');
  });

  it('не пускает чужой токен, часть токена и пустой ввод', () => {
    const list = 'tester-alpha,second-token';

    expect(isTesterToken('tester-beta', list)).toBe(false);
    expect(isTesterToken('tester', list)).toBe(false);
    expect(isTesterToken('', list)).toBe(false);
    expect(isTesterToken('   ', list)).toBe(false);
  });

  it('пустой список или отсутствие переменной ничего не открывают', () => {
    expect(isTesterToken('tester-alpha', '')).toBe(false);
    expect(isTesterToken('tester-alpha', ' , , ')).toBe(false);
    expect(isTesterToken('tester-alpha', null)).toBe(false);
    expect(isTesterToken('tester-alpha', undefined)).toBe(false);
  });
});
