import { describe, expect, it } from 'vitest';

import {
  MAX_REASONING_CHARS,
  MAX_REASONING_LINES,
  looksLikePlanOnly,
  reasoningExceedsLimit,
} from '../action-guard';

describe('лимит рассуждений', () => {
  it('срабатывает на превышение символов и строк', () => {
    expect(reasoningExceedsLimit('')).toBe(false);
    expect(reasoningExceedsLimit(undefined)).toBe(false);
    expect(reasoningExceedsLimit('короткое рассуждение')).toBe(false);
    expect(reasoningExceedsLimit('x'.repeat(MAX_REASONING_CHARS))).toBe(false);
    expect(reasoningExceedsLimit('x'.repeat(MAX_REASONING_CHARS + 1))).toBe(true);
  });

  it('обрывает длинный текст из коротких строк', () => {
    const exact = Array.from({ length: MAX_REASONING_LINES }, () => 'строка').join('\n');
    const extra = Array.from({ length: MAX_REASONING_LINES + 1 }, () => 'строка').join('\n');

    expect(reasoningExceedsLimit(exact)).toBe(false);
    expect(reasoningExceedsLimit(extra)).toBe(true);
  });
});

describe('looksLikePlanOnly', () => {
  it('ловит план и обещание будущих действий', () => {
    expect(looksLikePlanOnly('План:\n1. Прочитать файл\n2. Исправить ошибку')).toBe(true);
    expect(looksLikePlanOnly('Сейчас создам компонент и исправлю ошибку.')).toBe(true);
    expect(looksLikePlanOnly('Далее проверю сборку.')).toBe(true);
    expect(looksLikePlanOnly('I will create the file now.')).toBe(true);
    expect(looksLikePlanOnly('1. Первое действие\n2. Второе действие')).toBe(true);
  });

  it('не трогает итог выполненной работы и короткий ответ', () => {
    expect(looksLikePlanOnly('Готово: исправил обработчик и собрал проект.')).toBe(false);
    expect(looksLikePlanOnly('Файл уже прочитан, правок не нужно.')).toBe(false);
    expect(looksLikePlanOnly('Привет! Чем помочь?')).toBe(false);
    expect(looksLikePlanOnly('')).toBe(false);
  });
});
