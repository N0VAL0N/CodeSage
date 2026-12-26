import { describe, expect, it } from 'vitest';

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
});
