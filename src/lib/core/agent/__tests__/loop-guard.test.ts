import { describe, expect, it } from 'vitest';

import {
  LOOP_OUTPUT_SUFFIX_CHARS,
  LOOP_THINKING_SUFFIX_CHARS,
  detectOutputLoop,
  detectStagnation,
  detectStreamLoop,
  detectThinkingLoop,
  hasRepeatedParagraph,
  hasRepeatedSuffix,
  isReDerivedReasoning,
  loopEventName,
  loopRecoveryMessage,
  similarity,
  toolCallSignature,
} from '../loop-guard';

const PARAGRAPH =
  'Нужно проверить обработчик кнопки и убедиться, что состояние счётчика обновляется правильно.';

describe('стриминговые детекторы петель', () => {
  it('ловит повтор endings в thinking и видимом ответе', () => {
    const tail = 'повторяющаяся мысль '.repeat(10).slice(-LOOP_THINKING_SUFFIX_CHARS);
    const thinking = `${tail}${tail}`;
    expect(hasRepeatedSuffix(thinking, LOOP_THINKING_SUFFIX_CHARS)).toBe(true);
    expect(detectThinkingLoop(thinking)).toBe('thinking_loop');

    const outputTail = 'готово '.repeat(30).slice(-LOOP_OUTPUT_SUFFIX_CHARS);
    expect(detectOutputLoop(`${outputTail}${outputTail}`)).toBe('output_loop');
  });

  it('ловит абзац, повторённый три раза', () => {
    expect(hasRepeatedParagraph(`${PARAGRAPH}\n${PARAGRAPH}\n${PARAGRAPH}`)).toBe(true);
    expect(detectThinkingLoop(`${PARAGRAPH}\n${PARAGRAPH}\n${PARAGRAPH}`)).toBe('semantic_loop');
    expect(hasRepeatedParagraph(`${PARAGRAPH}\nдругой текст`)).toBe(false);
  });

  it('не трогает нормальный текст', () => {
    expect(detectStreamLoop('сначала прочитаю файл', 'Готово: правка применена.')).toBeNull();
  });
});

describe('stagnation и повтор reasoning', () => {
  it('считает Jaccard-похожесть и ловит одинаковые ходы', () => {
    expect(similarity('прочитай файл App', 'прочитай файл App')).toBe(1);
    expect(similarity('прочитай файл App', 'создай новый файл')).toBeLessThan(0.5);
    expect(detectStagnation(['один и тот же план действий', 'один и тот же план действий'])).toBe(
      true,
    );
    expect(detectStagnation(['первый план', 'совсем другой план'])).toBe(false);
  });

  it('узнаёт повтор мысли после детекта', () => {
    expect(isReDerivedReasoning('проверю обработчик кнопки', 'проверю обработчик кнопки')).toBe(true);
    expect(isReDerivedReasoning('проверю обработчик кнопки', 'создам новый компонент')).toBe(false);
  });
});

describe('tool_call_loop и события', () => {
  it('отпечаток не зависит от порядка ключей, но зависит от аргументов', () => {
    const left = toolCallSignature([
      { name: 'create_file', args: { path: 'src/A.tsx', content: 'export const a = 1;' } },
    ]);
    const same = toolCallSignature([
      { name: 'create_file', args: { content: 'export const a = 1;', path: 'src/A.tsx' } },
    ]);
    const different = toolCallSignature([
      { name: 'create_file', args: { path: 'src/B.tsx', content: 'export const a = 1;' } },
    ]);

    expect(left).toBe(same);
    expect(left).not.toBe(different);
  });

  it('даёт recovery-сообщение и имя события', () => {
    expect(loopRecoveryMessage('tool_call_loop')).toContain('повторяешь');
    expect(loopRecoveryMessage('stagnation')).toContain('повторяешься');
    expect(loopEventName('output_loop')).toBe('loop_detected');
    expect(loopEventName('stagnation')).toBe('stagnation');
    expect(loopEventName('re_derived_reasoning')).toBe('stagnation');
  });
});
