import { describe, expect, it } from 'vitest';

import {
  PLAN_NODE_IDS,
  advancePlan,
  buildPlanTimeline,
  buildWorkPlan,
  failPlanNode,
  fixBranchId,
  generateRealtimePlan,
  getNextStep,
  planDigest,
  resolvePlanBranch,
} from '../planner';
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

  it('хранит одну общую цель плана, но не включает её в отпечаток', () => {
    const plan = buildWorkPlan({ task: 'почини корзину', files: ['src/App.tsx'] });
    expect(plan.goal).toBe('почини корзину');
    expect(planDigest({ ...plan, goal: 'другая цель' })).toBe(planDigest(plan));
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

describe('fix-ветки таймлайна', () => {
  it('ошибка шага создаёт активную fix-ветку, не ломая основную линию', () => {
    const plan = buildWorkPlan({ task: 'почини кнопку', files: ['src/App.tsx'] });
    const failed = failPlanNode(plan, PLAN_NODE_IDS.verify);

    expect(failed.nodes.verify.status).toBe('failed');
    expect(failed.nodes.research.status).toBe('active');
    expect(failed.nodes.fix.status).toBe('pending');

    const branch = failed.branches?.[fixBranchId(PLAN_NODE_IDS.verify)];
    expect(branch).toMatchObject({
      parentId: PLAN_NODE_IDS.verify,
      status: 'active',
      title: plan.nodes.fix.title,
    });
    expect(branch?.instruction).toBe(plan.nodes.fix.instruction);
  });

  it('успешный fix возвращает родительский шаг в работу', () => {
    const plan = buildWorkPlan({ task: 'почини кнопку' });
    const failed = failPlanNode(plan, PLAN_NODE_IDS.verify);
    const fixed = resolvePlanBranch(failed, fixBranchId(PLAN_NODE_IDS.verify), true);

    expect(fixed.nodes.verify.status).toBe('active');
    expect(fixed.branches?.[fixBranchId(PLAN_NODE_IDS.verify)].status).toBe('done');
  });

  it('безуспешный fix помечает ветку failed и не двигает основную линию', () => {
    const plan = buildWorkPlan({ task: 'почини кнопку' });
    const failed = failPlanNode(plan, PLAN_NODE_IDS.verify);
    const retried = resolvePlanBranch(failed, fixBranchId(PLAN_NODE_IDS.verify), false);

    expect(retried.nodes.verify.status).toBe('failed');
    expect(retried.branches?.[fixBranchId(PLAN_NODE_IDS.verify)].status).toBe('failed');
  });

  it('успех шага закрывает его fix-ветку и активирует следующий узел', () => {
    const plan = buildWorkPlan({ task: 'почини кнопку' });
    const failed = failPlanNode(plan, PLAN_NODE_IDS.fix);
    const fixed = resolvePlanBranch(failed, fixBranchId(PLAN_NODE_IDS.fix), true);
    const verified = advancePlan(fixed, PLAN_NODE_IDS.fix, true);

    expect(verified.nodes.fix.status).toBe('done');
    expect(verified.nodes.verify.status).toBe('active');
    expect(verified.branches?.[fixBranchId(PLAN_NODE_IDS.fix)]).toBeUndefined();
  });

  it('таймлайн держит основную линию по onSuccess и кладёт fix под упавший шаг', () => {
    const plan = failPlanNode(buildWorkPlan({ task: 'почини кнопку' }), PLAN_NODE_IDS.verify);
    const timeline = buildPlanTimeline(plan);

    expect(timeline.main.map((card) => card.nodeId)).toEqual(['research', 'fix', 'verify']);
    expect(timeline.main[2].status).toBe('failed');
    expect(timeline.branches).toHaveLength(1);
    expect(timeline.branches[0]).toMatchObject({
      kind: 'fix',
      parentId: PLAN_NODE_IDS.verify,
      status: 'active',
    });
  });

  it('planDigest не учитывает ветки: контракт серверного отпечатка не изменился', () => {
    const base = buildWorkPlan({ task: 'почини кнопку' });
    const withBranches = failPlanNode(base, PLAN_NODE_IDS.verify);
    const sameNodes = {
      ...base,
      nodes: Object.fromEntries(
        Object.entries(withBranches.nodes).map(([id, node]) => [
          id,
          { ...node, status: base.nodes[id].status },
        ]),
      ),
      branches: withBranches.branches,
    };

    expect(planDigest(sameNodes)).toBe(planDigest(base));
  });
});
