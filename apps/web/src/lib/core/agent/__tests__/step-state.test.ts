import { describe, expect, it } from 'vitest';

import { MAX_LOOP_RECOVERIES, MAX_REPEAT_READ_ROUNDS } from '../loop-guard';
import { StepState } from '../step-state';

describe('StepState', () => {
  it('текст без действия не закрывает шаг, а ошибка запрещает закрытие', () => {
    const state = new StepState();
    expect(state.hasAction).toBe(false);

    state.recordToolOutcome(true);
    expect(state.lastToolFailed).toBe(true);

    state.recordToolOutcome(false);
    expect(state.lastToolFailed).toBe(false);
    expect(state.hasAction).toBe(true);
  });

  it('патч считается продуктивным действием и сбрасывает ошибку', () => {
    const state = new StepState();
    state.recordToolOutcome(true);
    state.recordPatchApplied();

    expect(state.hasAction).toBe(true);
    expect(state.hasProductiveAction).toBe(true);
    expect(state.lastToolFailed).toBe(false);
    expect(state.mutationCount).toBe(1);
  });

  it('предпросмотр и снимок актуальны, пока файлы не менялись', () => {
    const state = new StepState();
    state.recordPreview();
    state.recordSnapshot();
    expect(state.previewIsCurrent()).toBe(true);
    expect(state.snapshotIsCurrent()).toBe(true);

    state.recordProductiveMutation();
    expect(state.previewIsCurrent()).toBe(false);
    expect(state.snapshotIsCurrent()).toBe(false);
  });

  it('считает коммиты и обрывы, сбрасывает шаг без потери счётчиков', () => {
    const state = new StepState();
    state.recordCommit();
    state.recordCommit();
    state.recordProductiveMutation();
    expect(state.recordTruncation()).toBe(1);
    state.markAction();

    state.resetStep();
    expect(state.hasAction).toBe(false);
    expect(state.hasProductiveAction).toBe(false);
    expect(state.truncationRetries).toBe(0);
    expect(state.commitCount).toBe(2);
    expect(state.mutationCount).toBe(1);
  });

  it('помнит успешные инструменты шага и сбрасывает их на следующем шаге', () => {
    const state = new StepState();
    state.recordToolSuccess('github_push');
    expect(state.succeededTools.has('github_push')).toBe(true);

    state.resetStep();
    expect(state.succeededTools.size).toBe(0);
  });

  it('публикация в GitHub продуктивна, но предпросмотр не считает устаревшим', () => {
    const state = new StepState();
    state.recordPreview();
    state.recordProductiveAction();

    expect(state.hasProductiveAction).toBe(true);
    expect(state.previewIsCurrent()).toBe(true);
  });

  it('обрыв потока просит продолжить один раз и сбрасывается на действии', () => {
    const state = new StepState();
    expect(state.recordStreamInterrupt()).toBe(1);
    expect(state.recordStreamInterrupt()).toBe(2);

    state.recordCommit();
    expect(state.streamInterrupts).toBe(0);

    state.recordStreamInterrupt();
    state.resetStep();
    expect(state.streamInterrupts).toBe(0);
  });

  it('ловит застой рассуждений и повтор после детекта петли', () => {
    const state = new StepState();
    const reason = 'Читаю App.tsx, затем правлю обработчик клика и проверяю сборку.';

    expect(state.observeReasoning(reason)).toBeNull();
    expect(state.observeReasoning('Совсем другая мысль про стили и вёрстку страницы.')).toBeNull();
    expect(state.observeReasoning(reason)).toBeNull();

    state.markLoopReasoning(reason);
    expect(state.observeReasoning(reason)).toBe('re_derived_reasoning');

    state.rememberReasoning(undefined);
    expect(state.reasoningHistory).toEqual([]);
    state.rememberReasoning('новый ход', true);
    expect(state.reasoningHistory).toEqual(['новый ход']);
  });

  it('последовательность вызовов считается повтором со второго одинакового раунда', () => {
    const state = new StepState();
    expect(state.recordToolSignature('aaaa')).toBe(false);
    expect(state.recordToolSignature('bbbb')).toBe(false);
    expect(state.recordToolSignature('bbbb')).toBe(true);
    expect(state.repeatedToolRounds).toBe(1);
  });

  it('лимит recovery после петель и повторов чтения считаются одним местом', () => {
    const state = new StepState();
    for (let attempt = 1; attempt <= MAX_LOOP_RECOVERIES; attempt += 1) {
      expect(state.recordLoopRecovery()).toBe(false);
    }
    expect(state.recordLoopRecovery()).toBe(true);

    for (let attempt = 1; attempt <= MAX_REPEAT_READ_ROUNDS; attempt += 1) {
      expect(state.recordRepeatRead()).toBe(false);
    }
    expect(state.recordRepeatRead()).toBe(true);
  });
});
