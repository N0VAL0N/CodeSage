import { describe, expect, it } from 'vitest';

import { PLAN_NODE_IDS, generateRealtimePlan, getNextStep } from '../planner';
import type { PreflightResult } from '../preflight';

function preflight(overrides: Partial<PreflightResult> = {}): PreflightResult {
  return {
    hasErrors: false,
    errors: [],
    stats: { totalFiles: 3, heaviestFiles: ['src/App.tsx', 'src/cart.ts'], totalChars: 1200 },
    ...overrides,
  };
}

describe('generateRealtimePlan', () => {
  it('собирает граф из трёх узлов и стартует с исследования', async () => {
    const plan = await generateRealtimePlan('почини корзину', preflight());

    expect(plan.startNodeId).toBe(PLAN_NODE_IDS.research);
    expect(Object.keys(plan.nodes)).toEqual(['research', 'fix', 'verify']);
    expect(plan.nodes.research.onSuccess).toBe('fix');
    expect(plan.nodes.fix.onSuccess).toBe('verify');
    expect(plan.nodes.verify.onFailure).toBe('fix');
  });

  it('кладёт задачу и ошибки в инструкцию, а не теряет их', async () => {
    const plan = await generateRealtimePlan(
      'почини корзину',
      preflight({
        hasErrors: true,
        errors: [{ path: 'src/cart.ts', message: 'Строка 4: await вне async' }],
      }),
    );

    expect(plan.nodes.research.instruction).toContain('почини корзину');
    expect(plan.nodes.research.instruction).toContain('src/cart.ts');
    expect(plan.nodes.fix.instruction).toContain('минимальным патчем');
  });

  it('без ошибок предлагает улучшения, а не выдумывает починку', async () => {
    const plan = await generateRealtimePlan('ускорь сборку', preflight());

    expect(plan.nodes.fix.instruction).toContain('ускорь сборку');
    expect(plan.nodes.fix.instruction).not.toContain('Исправь найденные ошибки');
  });

  it('пустой проект не ломает план', async () => {
    const plan = await generateRealtimePlan('', preflight({ stats: { totalFiles: 0, heaviestFiles: [], totalChars: 0 } }));

    expect(plan.nodes.research.instruction).toContain('проект пуст');
    expect(plan.nodes.research.instruction).toContain('разобраться в проекте');
  });
});

describe('getNextStep', () => {
  it('идёт по переходам узла', async () => {
    const plan = await generateRealtimePlan('задача', preflight());

    expect(getNextStep(plan, 'research', true)).toBe('fix');
    expect(getNextStep(plan, 'verify', true)).toBeNull();
    expect(getNextStep(plan, 'verify', false)).toBe('fix');
  });

  it('неизвестный узел — конец плана', async () => {
    const plan = await generateRealtimePlan('задача', preflight());
    expect(getNextStep(plan, 'nope', true)).toBeNull();
  });
});
