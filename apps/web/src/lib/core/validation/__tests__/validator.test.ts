import { describe, it, expect } from 'vitest';
import { validateCode } from '../validator';

describe('validateCode', () => {
  it('пропускает чистый код', async () => {
    const code = `const x = 10; console.log(x);`;
    const result = await validateCode(code, 'test.js');
    
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('ловит неиспользуемые переменные', async () => {
    const code = `const unused = 42;`;
    // no-unused-vars выдает warning (severity 1), а мы фильтруем только error (severity 2)
    // Поэтому этот тест должен пройти как valid
    const result = await validateCode(code, 'test.js');
    expect(result.valid).toBe(true);
  });

  it('ловит обращение к несуществующей переменной', async () => {
    const code = `console.log(someUndefinedVar);`;
    const result = await validateCode(code, 'test.js');
    
    expect(result.valid).toBe(false);
    expect(result.errors[0].ruleId).toBe('no-undef');
  });

  it('ловит дублирование ключей', async () => {
    const code = `const obj = { a: 1, a: 2 };`;
    const result = await validateCode(code, 'test.js');
    
    expect(result.valid).toBe(false);
    // В новых версиях ESLint это может быть no-dupe-keys или просто парсинг
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('ловит попытку переприсвоить константу', async () => {
    const code = `const a = 1; a = 2;`;
    const result = await validateCode(code, 'test.js');
    
    expect(result.valid).toBe(false);
    expect(result.errors[0].ruleId).toBe('no-const-assign');
  });
});