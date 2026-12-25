import { describe, expect, it } from 'vitest';

import { agentPlanView, currentPlanStep } from '../global-plan';
import { planStepsFromGenerated, type PlanDocument } from '../../plan';

function document(): PlanDocument {
  return {
    version: 1,
    sessionId: 'session-1',
    trackId: 'track',
    unitId: null,
    source: 'llm',
    steps: planStepsFromGenerated([
      { seq: 1, title: 'Прочитать App', instruction: 'Открой src/App.tsx', type: 'read' },
      { seq: 2, title: 'Поправить App', instruction: 'Замени обработчик', type: 'refactor' },
    ]),
    updatedAt: 123,
  };
}

describe('agentPlanView', () => {
  it('отдаёт текущий шаг и прогресс из KV-документа', () => {
    const view = agentPlanView(document());

    expect(view.sessionId).toBe('session-1');
    expect(view.goal).toBeNull();
    expect(view.steps).toHaveLength(2);
    expect(view.currentStep?.title).toBe('Прочитать App');
    expect(view.progress).toMatchObject({ done: 0, total: 2, current: 1 });
    expect(view.updatedAt).toBe(123);
    expect(currentPlanStep(view)?.id).toBe(view.steps[0].id);
  });

  it('отдаёт общую цель плана для шапки канваса', () => {
    const doc = { ...document(), goal: 'Сделать лендинг с тарифами' };
    expect(agentPlanView(doc).goal).toBe('Сделать лендинг с тарифами');
  });

  it('после закрытия шага текущим становится следующий', () => {
    const doc = document();
    doc.steps[0].status = 'done';
    doc.steps[1].status = 'done';

    const view = agentPlanView(doc);
    expect(view.currentStep).toBeNull();
    expect(view.progress).toMatchObject({ done: 2, total: 2 });
  });
});
