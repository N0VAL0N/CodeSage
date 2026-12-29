import { beforeEach, describe, expect, it } from 'vitest';

import { firstUnit, unitSteps } from '@codesage/content/curriculum';
import {
  AGENT_PLAN_KEY_PREFIX,
  DEFAULT_STEP_XP,
  PLAN_TTL_SEC,
  agentPlanKey,
  createPlanRepository,
  hintLevelFor,
  isPlanExhausted,
  nextStepOf,
  planKey,
  planProgress,
  type PlanRepository,
  type PlanStorage,
} from '../repository';

interface MemoryStorage extends PlanStorage {
  entries: Map<string, string>;
  lastTtl: number | null;
}

/** Тот же контракт, что у KV: Map вместо Redis, TTL только запоминаем. */
function memoryStorage(): MemoryStorage {
  const entries = new Map<string, string>();
  const storage: MemoryStorage = {
    entries,
    lastTtl: null,
    async get(key) {
      return entries.get(key) ?? null;
    },
    async set(key, value, ttlSec) {
      entries.set(key, value);
      storage.lastTtl = ttlSec ?? null;
    },
    async del(key) {
      entries.delete(key);
    },
  };

  return storage;
}

describe('PlanRepository', () => {
  let storage: MemoryStorage;
  let repository: PlanRepository;
  const sessionId = 'session-1';

  beforeEach(() => {
    storage = memoryStorage();
    repository = createPlanRepository(storage);
  });

  it('собирает детерминированный маршрут из контента', async () => {
    const unit = firstUnit();
    const plan = await repository.startFromCurriculum(sessionId);

    expect(plan.unitId).toBe(unit.id);
    expect(plan.source).toBe('curriculum');
    expect(plan.steps).toHaveLength(unit.steps.length);

    const other = await repository.startFromCurriculum('session-2');
    expect(other.steps.map((step) => step.id)).toEqual(plan.steps.map((step) => step.id));
    expect(other.steps.map((step) => step.xp)).toEqual(plan.steps.map((step) => step.xp));
  });

  it('ставит план в KV с ключом сессии и TTL', async () => {
    await repository.startFromCurriculum(sessionId);

    expect(storage.entries.has(planKey(sessionId))).toBe(true);
    expect(storage.lastTtl).toBe(PLAN_TTL_SEC);
  });

  it('общий план агента живёт под отдельным префиксом', async () => {
    const agent = createPlanRepository(storage, Date.now, AGENT_PLAN_KEY_PREFIX);
    await agent.startFromGenerated(sessionId, [
      { seq: 1, title: 'Прочитать App', instruction: 'Открой src/App.tsx', type: 'read' },
    ]);

    expect(storage.entries.has(agentPlanKey(sessionId))).toBe(true);
    // Учебный маршрут не перетёрт: у него другой ключ.
    expect(storage.entries.has(planKey(sessionId))).toBe(false);

    const restored = await createPlanRepository(storage, Date.now, AGENT_PLAN_KEY_PREFIX).getPlan(
      sessionId,
    );
    expect(restored?.steps[0].title).toBe('Прочитать App');
  });

  it('дописывает этапы новой задачи, сохраняя закрытые шаги и нумерацию', async () => {
    const agent = createPlanRepository(storage, Date.now, AGENT_PLAN_KEY_PREFIX);
    const first = await agent.startFromGenerated(
      sessionId,
      [{ seq: 1, title: 'Сделать лендинг', instruction: 'Собери страницу', type: 'refactor' }],
      { goal: 'Сделать лендинг' },
    );
    await agent.updateStep(sessionId, first.steps[0].id, { status: 'done' });
    expect(isPlanExhausted((await agent.getPlan(sessionId))!)).toBe(true);

    const extended = await agent.appendGenerated(
      sessionId,
      [
        { seq: 1, title: 'Добавить тёмную тему', instruction: 'Поправь styles.css', type: 'refactor' },
        { seq: 2, title: 'Проверить сборку', instruction: 'start_preview', type: 'read' },
      ],
      { goal: 'Добавить тёмную тему' },
    );

    expect(extended?.steps.map((step) => step.seq)).toEqual([1, 2, 3]);
    expect(extended?.steps[0].status).toBe('done');
    expect(extended?.steps.slice(1).map((step) => step.title)).toEqual([
      'Добавить тёмную тему',
      'Проверить сборку',
    ]);
    expect(extended?.steps.slice(1).every((step) => step.status === 'pending')).toBe(true);
    expect(extended?.goal).toBe('Добавить тёмную тему');
    expect(isPlanExhausted(extended!)).toBe(false);
    // Текущий шаг снова есть: канвас получает новый пункт плана.
    expect(nextStepOf(extended!)?.title).toBe('Добавить тёмную тему');
  });

  it('не дописывает этапы, если плана ещё нет', async () => {
    const agent = createPlanRepository(storage, Date.now, AGENT_PLAN_KEY_PREFIX);
    await expect(
      agent.appendGenerated(sessionId, [
        { seq: 1, title: 'Что-то', instruction: 'Сделай', type: 'read' },
      ]),
    ).resolves.toBeNull();
  });

  it('переживает холодный старт: новый инстанс видит тот же план', async () => {
    const started = await repository.startFromCurriculum(sessionId);
    const firstStep = started.steps[0];

    // Новый процесс: другой экземпляр репозитория, тот же storage (Redis).
    const restarted = createPlanRepository(storage);
    const restored = await restarted.getPlan(sessionId);

    expect(restored?.steps.map((step) => step.id)).toEqual(started.steps.map((step) => step.id));
    expect(restored?.steps[0].status).toBe('pending');

    await restarted.updateStep(sessionId, firstStep.id, { status: 'done' });
    const again = await createPlanRepository(storage).getPlan(sessionId);
    expect(again?.steps[0].status).toBe('done');
  });

  it('закрывает шаг идемпотентно: XP начисляется один раз', async () => {
    const plan = await repository.startFromCurriculum(sessionId);
    const step = plan.steps[0];

    const first = await repository.updateStep(sessionId, step.id, { status: 'done' });
    expect(first?.awardedXp).toBe(step.xp);
    expect(first?.alreadyDone).toBe(false);

    const second = await repository.updateStep(sessionId, step.id, { status: 'done' });
    expect(second?.awardedXp).toBe(0);
    expect(second?.alreadyDone).toBe(true);

    const xp = step.xp ?? DEFAULT_STEP_XP;
    expect(planProgress(second!.doc).xp).toBe(xp);
  });

  it('восстанавливает прогресс по закрытым seq после перезагрузки', async () => {
    const plan = await repository.startFromCurriculum(sessionId);
    const [firstStep, secondStep] = plan.steps;

    const restored = await repository.applyDoneSeqs(sessionId, [firstStep.seq, secondStep.seq]);
    const progress = planProgress(restored!);

    expect(progress.done).toBe(2);
    expect(progress.current).toBe(plan.steps[2].seq);
    expect(nextStepOf(restored!)?.id).toBe(plan.steps[2].id);

    // Повторная синхронизация ничего не ломает и не начисляет XP дважды.
    const repeated = await repository.applyDoneSeqs(sessionId, [firstStep.seq]);
    expect(planProgress(repeated!).xp).toBe(progress.xp);
  });

  it('поднимает уровень подсказки с каждой попыткой и упирается в 5', async () => {
    const plan = await repository.startFromCurriculum(sessionId);
    const step = plan.steps[0];

    const levels: number[] = [];
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      const outcome = await repository.recordAttempt(sessionId, step.id);
      levels.push(outcome!.hintLevel);
      expect(outcome!.attempts).toBe(attempt);
    }

    expect(levels).toEqual([1, 2, 3, 4, 5, 5]);
    expect(hintLevelFor(0)).toBe(0);
  });

  it('после лимита попыток предлагает соседний шаг', async () => {
    const plan = await repository.startFromCurriculum(sessionId);
    const [firstStep, secondStep] = plan.steps;

    let outcome = await repository.recordAttempt(sessionId, firstStep.id);
    expect(outcome!.exhausted).toBe(false);
    expect(outcome!.step?.status).toBe('active');

    for (let attempt = 0; attempt < 3; attempt += 1) {
      outcome = await repository.recordAttempt(sessionId, firstStep.id);
    }

    expect(outcome!.attempts).toBe(4);
    expect(outcome!.exhausted).toBe(true);
    expect(outcome!.nextStepTitle).toBe(secondStep.title);
  });

  it('возвращает null для чужого шага и не падает на битом KV', async () => {
    await repository.startFromCurriculum(sessionId);

    expect(await repository.updateStep(sessionId, 'нет-такого', { status: 'done' })).toBeNull();
    expect(await repository.recordAttempt(sessionId, 'нет-такого')).toBeNull();

    storage.entries.set(planKey(sessionId), '{не json');
    expect(await repository.getPlan(sessionId)).toBeNull();
  });

  it('строит план модели без ключей прогресса и с ценой по умолчанию', async () => {
    const plan = await repository.startFromGenerated(sessionId, [
      { seq: 2, title: 'Второй', instruction: 'Разбери второй', type: 'debug' },
      { seq: 1, title: 'Первый', instruction: 'Прочитай первый', type: 'read' },
    ]);

    expect(plan.source).toBe('llm');
    expect(plan.goal).toBeNull();
    expect(plan.unitId).toBeNull();
    expect(plan.steps.map((step) => step.title)).toEqual(['Первый', 'Второй']);
    expect(plan.steps.map((step) => step.seq)).toEqual([1, 2]);
    expect(plan.steps.every((step) => step.xp === DEFAULT_STEP_XP)).toBe(true);
    expect(plan.steps.every((step) => step.key === null)).toBe(true);
  });

  it('сохраняет общую цель плана в KV и возвращает её после холодного старта', async () => {
    const agent = createPlanRepository(storage, Date.now, AGENT_PLAN_KEY_PREFIX);
    await agent.startFromGenerated(
      sessionId,
      [{ seq: 1, title: 'Собрать страницу', instruction: 'Сделай лендинг', type: 'refactor' }],
      { goal: 'Сделать лендинг с тарифами' },
    );

    const restored = await createPlanRepository(storage, Date.now, AGENT_PLAN_KEY_PREFIX).getPlan(
      sessionId,
    );
    expect(restored?.goal).toBe('Сделать лендинг с тарифами');
  });

  it('сохраняет микро-план этапа в KV и возвращает его без изменений', async () => {
    const agent = createPlanRepository(storage, Date.now, AGENT_PLAN_KEY_PREFIX);
    await agent.startFromGenerated(sessionId, [
      {
        seq: 1,
        title: 'Починить App',
        instruction: 'Исправь обработчик.',
        type: 'debug',
        substeps: ['Прочитай src/App.tsx', 'Замени обработчик', 'Проверь сборку'],
      },
    ]);

    const restored = await createPlanRepository(storage, Date.now, AGENT_PLAN_KEY_PREFIX).getPlan(
      sessionId,
    );
    expect(restored?.steps[0].substeps).toEqual([
      'Прочитай src/App.tsx',
      'Замени обработчик',
      'Проверь сборку',
    ]);
  });

  it('стартует с указанного юнита маршрута', async () => {
    const unit = firstUnit();
    const expected = unitSteps(unit.id)[1];

    const plan = await repository.startFromCurriculum(sessionId, { unitId: unit.id });
    expect(plan.steps[1].key).toBe(`${unit.id}/${expected.id}`);
  });

  it('сбрасывает план сессии', async () => {
    await repository.startFromCurriculum(sessionId);
    await repository.reset(sessionId);

    expect(await repository.getPlan(sessionId)).toBeNull();
  });
});
