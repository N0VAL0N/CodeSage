import { createPlanRepository, type PlanRepository, type PlanStorage } from '../core/plan';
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

const globalForPlan = globalThis as unknown as { __codesagePlanRepo?: PlanRepository };

export function getPlanRepository(): PlanRepository {
  if (globalForPlan.__codesagePlanRepo) return globalForPlan.__codesagePlanRepo;

  const repository = createPlanRepository(storageFromKv(getKv()));
  globalForPlan.__codesagePlanRepo = repository;

  return repository;
}

/** Только для тестов: сбросить синглтон между кейсами. */
export function resetPlanRepository(): void {
  delete globalForPlan.__codesagePlanRepo;
}
