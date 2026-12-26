import { describe, expect, it } from 'vitest';

import { firstUnit, stepKey, unitsInOrder } from '../../../../content/curriculum';
import {
  EMPTY_PROGRESS,
  XP_PER_LEVEL,
  dayGap,
  levelFromXp,
  mergeProgress,
  nextCurriculumStep,
  registerStep,
  routeProgress,
  touchStreak,
  xpIntoLevel,
  xpToNextLevel,
} from '../progress';

describe('уровень и XP', () => {
  it('считает уровень по накопленному XP', () => {
    expect(levelFromXp(0)).toBe(1);
    expect(levelFromXp(XP_PER_LEVEL - 1)).toBe(1);
    expect(levelFromXp(XP_PER_LEVEL)).toBe(2);
    expect(levelFromXp(XP_PER_LEVEL * 2 + 5)).toBe(3);
  });

  it('показывает остаток до следующего уровня', () => {
    expect(xpIntoLevel(XP_PER_LEVEL + 30)).toBe(30);
    expect(xpToNextLevel(XP_PER_LEVEL + 30)).toBe(XP_PER_LEVEL - 30);
    expect(xpToNextLevel(0)).toBe(XP_PER_LEVEL);
  });
});

describe('стрик', () => {
  it('считает разницу дней в UTC', () => {
    expect(dayGap(null, '2026-01-01')).toBe(Number.POSITIVE_INFINITY);
    expect(dayGap('2026-01-01', '2026-01-01')).toBe(0);
    expect(dayGap('2026-01-01', '2026-01-02')).toBe(1);
    expect(dayGap('2026-01-01', '2026-01-05')).toBe(4);
  });

  it('не меняет прогресс при повторной активности в тот же день', () => {
    const progress = { ...EMPTY_PROGRESS, streakDays: 4, lastActiveDay: '2026-01-01' };
    expect(touchStreak(progress, '2026-01-01')).toBe(progress);
  });

  it('продолжает стрик на следующий день и начинает заново после пропуска', () => {
    const progress = { ...EMPTY_PROGRESS, streakDays: 4, lastActiveDay: '2026-01-01' };

    const nextDay = touchStreak(progress, '2026-01-02');
    expect(nextDay.streakDays).toBe(5);
    expect(nextDay.lastActiveDay).toBe('2026-01-02');

    const afterGap = touchStreak(progress, '2026-01-04');
    expect(afterGap.streakDays).toBe(1);
  });
});

describe('закрытие шага', () => {
  const unit = firstUnit();
  const [firstStep] = unit.steps;
  const firstKey = stepKey(unit.id, firstStep.id);

  it('начисляет XP и запоминает ключ шага', () => {
    const progress = registerStep(EMPTY_PROGRESS, { key: firstKey, xp: firstStep.xp }, '2026-01-01');

    expect(progress.xp).toBe(firstStep.xp);
    expect(progress.completedKeys).toEqual([firstKey]);
    expect(progress.streakDays).toBe(1);
  });

  it('не начисляет XP второй раз за тот же ключ', () => {
    const once = registerStep(EMPTY_PROGRESS, { key: firstKey, xp: firstStep.xp }, '2026-01-01');
    const twice = registerStep(once, { key: firstKey, xp: firstStep.xp }, '2026-01-02');

    expect(twice.xp).toBe(once.xp);
    expect(twice.completedKeys).toHaveLength(1);
    // Активность при этом засчитывается: стрик растёт.
    expect(twice.streakDays).toBe(2);
  });

  it('шаг без ключа (план модели) добавляет XP каждый раз', () => {
    const once = registerStep(EMPTY_PROGRESS, { key: null, xp: 10 }, '2026-01-01');
    const twice = registerStep(once, { key: null, xp: 10 }, '2026-01-01');

    expect(twice.xp).toBe(20);
    expect(twice.completedKeys).toHaveLength(0);
  });
});

describe('маршрут', () => {
  const units = unitsInOrder();
  const first = units[0];
  const firstKey = stepKey(first.id, first.steps[0].id);
  const secondKey = stepKey(first.id, first.steps[1].id);

  it('ведёт к первому незакрытому шагу', () => {
    const next = nextCurriculumStep(EMPTY_PROGRESS);
    expect(next?.unit.id).toBe(first.id);
    expect(next?.step.id).toBe(first.steps[0].id);

    const advanced = nextCurriculumStep({ ...EMPTY_PROGRESS, completedKeys: [firstKey] });
    expect(advanced?.step.id).toBe(first.steps[1].id);
  });

  it('переходит на следующий юнит, когда первый закрыт целиком', () => {
    const doneFirstUnit = {
      ...EMPTY_PROGRESS,
      completedKeys: first.steps.map((step) => stepKey(first.id, step.id)),
    };

    const next = nextCurriculumStep(doneFirstUnit);
    expect(next?.unit.id).toBe(units[1].id);
  });

  it('возвращает null, когда маршрут пройден', () => {
    const everything = units.flatMap((unit) =>
      unit.steps.map((step) => stepKey(unit.id, step.id)),
    );

    expect(nextCurriculumStep({ ...EMPTY_PROGRESS, completedKeys: everything })).toBeNull();
  });

  it('считает прогресс по шагам и юнитам', () => {
    const progress = { ...EMPTY_PROGRESS, completedKeys: [firstKey, secondKey] };
    const route = routeProgress(progress);

    expect(route.doneSteps).toBe(2);
    expect(route.totalUnits).toBe(units.length);
    expect(route.doneUnits).toBe(0);
  });
});

describe('mergeProgress', () => {
  it('объединяет ключи и не суммирует XP одного и того же шага', () => {
    const local = {
      xp: 30,
      completedKeys: ['unit-a/one'],
      streakDays: 2,
      lastActiveDay: '2026-01-02',
    };
    const remote = {
      xp: 50,
      completedKeys: ['unit-a/one', 'unit-a/two'],
      streakDays: 5,
      lastActiveDay: '2026-01-03',
    };

    const merged = mergeProgress(local, remote);

    expect(merged.xp).toBe(50);
    expect(merged.completedKeys).toEqual(['unit-a/one', 'unit-a/two']);
    expect(merged.streakDays).toBe(5);
    expect(merged.lastActiveDay).toBe('2026-01-03');
  });

  it('берёт локальный прогресс гостя, если на сервере пусто', () => {
    const local = {
      xp: 12,
      completedKeys: ['unit/step'],
      streakDays: 1,
      lastActiveDay: '2026-02-01',
    };

    expect(mergeProgress(local, EMPTY_PROGRESS)).toEqual(local);
  });

  it('не теряет день активности, если он есть только в одном снимке', () => {
    const merged = mergeProgress(
      { ...EMPTY_PROGRESS, lastActiveDay: '2026-03-10' },
      { ...EMPTY_PROGRESS, lastActiveDay: null },
    );

    expect(merged.lastActiveDay).toBe('2026-03-10');
  });

  it('берёт стрик более свежего снимка, а не максимум', () => {
    const stale = {
      xp: 100,
      completedKeys: [],
      streakDays: 9,
      lastActiveDay: '2026-01-01',
    };
    const fresh = {
      xp: 100,
      completedKeys: [],
      streakDays: 1,
      lastActiveDay: '2026-03-01',
    };

    const merged = mergeProgress(stale, fresh);
    expect(merged.streakDays).toBe(1);
    expect(merged.lastActiveDay).toBe('2026-03-01');

    // Свежий снимок может быть и локальным: направление не важно.
    expect(mergeProgress(fresh, stale).streakDays).toBe(1);
  });

});