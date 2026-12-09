import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { PlanStore } from '../store';

describe('PlanStore', () => {
  let store: PlanStore;
  const sessionId = 'test-session-1';

  beforeEach(() => {
    // Используем in-memory базу для тестов
    store = new PlanStore();
  });

  afterEach(() => {
    store.close();
  });

  it('создаёт и достаёт шаг', () => {
    const step = store.createStep(sessionId, 1, 'Шаг 1', 'Сделай что-то', 'read');
    expect(step.id).toBeDefined();
    expect(step.status).toBe('pending');

    const fetched = store.getStep(step.id);
    expect(fetched).toBeDefined();
    expect(fetched?.title).toBe('Шаг 1');
  });

  it('возвращает шаги в правильном порядке', () => {
    store.createStep(sessionId, 2, 'Шаг 2', 'Инструкция 2', 'debug');
    store.createStep(sessionId, 1, 'Шаг 1', 'Инструкция 1', 'read');
    
    const steps = store.getSteps(sessionId);
    expect(steps).toHaveLength(2);
    expect(steps[0].seq).toBe(1);
    expect(steps[1].seq).toBe(2);
  });

  it('обновляет статус и токены', () => {
    const step = store.createStep(sessionId, 1, 'Шаг 1', 'Инструкция', 'read');
    store.updateStep(step.id, 'done', 'Всё отлично', 150);

    const updated = store.getStep(step.id);
    expect(updated?.status).toBe('done');
    expect(updated?.result).toBe('Всё отлично');
    expect(updated?.tokensUsed).toBe(150);
  });

  it('очищает сессию', () => {
    store.createStep(sessionId, 1, 'Шаг 1', 'Инструкция', 'read');
    store.clearSession(sessionId);
    expect(store.getSteps(sessionId)).toHaveLength(0);
  });
});