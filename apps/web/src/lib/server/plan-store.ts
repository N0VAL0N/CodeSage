import {
  AGENT_PLAN_KEY_PREFIX,
  createPlanRepository,
  type PlanRepository,
  type PlanStorage,
} from '../core/plan';
import { getKv, type KvStore } from './kv';

/**
 * Репозиторий плана поверх общего KV (Upstash в проде, память процесса без
 * ключей). Синглтон на процесс: dev-сервер перезагружает модули, а Map внутри
 * memory-бэкенда терять при этом нельзя.
 */

function storageFromKv(kv: KvStore): PlanStorage {
  return {
    get: (key) => kv.get(key),
    set: (key, value, ttlSec) => kv.set(key, value, ttlSec),
    del: (key) => kv.del(key),
  };
}

const globalForPlan = globalThis as unknown as {
  __codesagePlanRepo?: PlanRepository;
  __codesageAgentPlanRepo?: PlanRepository;
};

export function getPlanRepository(): PlanRepository {
  if (globalForPlan.__codesagePlanRepo) return globalForPlan.__codesagePlanRepo;

  const repository = createPlanRepository(storageFromKv(getKv()));
  globalForPlan.__codesagePlanRepo = repository;

  return repository;
}

/**
 * Общий план агента: тот же код, другой префикс KV. Учебный маршрут и план
 * задачи не должны перетирать друг друга.
 */
export function getAgentPlanRepository(): PlanRepository {
  if (globalForPlan.__codesageAgentPlanRepo) return globalForPlan.__codesageAgentPlanRepo;

  const repository = createPlanRepository(storageFromKv(getKv()), Date.now, AGENT_PLAN_KEY_PREFIX);
  globalForPlan.__codesageAgentPlanRepo = repository;

  return repository;
}

/** Только для тестов: сбросить синглтоны между кейсами. */
export function resetPlanRepository(): void {
  delete globalForPlan.__codesagePlanRepo;
  delete globalForPlan.__codesageAgentPlanRepo;
}
