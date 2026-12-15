import {
  advancePlan,
  buildWorkPlan,
  failPlanNode,
  markPlanNode,
  planDigest,
  resolvePlanBranch,
  type PlanNodeStatus,
  type RealtimePlan,
} from "@/lib/core/agent/planner";

/**
 * План работы агента для текущей сессии — на устройстве.
 *
 * Модель вызывается дважды на сценарий (план и отчёт), а шаги плана
 * обновляются локально: каждое выполненное действие помечает узел здесь, без
 * запросов. На сервер уходит только `planDigest` — короткий отпечаток, чтобы
 * план не стоил токенов и не менял кэш-префикс.
 *
 * Паттерн — как у остальных клиентских сторов: снимок, подписка, стабильная
 * ссылка. Планы переживают перезагрузку вкладки (localStorage), но не чистку
 * браузера.
 */

const STORAGE_KEY = "codesage:work-plans:v1";
/** Больше восьми планов не храним: это кэш интерфейса, а не архив. */
const MAX_PLANS = 8;

interface StoredPlan {
  plan: RealtimePlan;
  updatedAt: number;
}

interface StoredPlans {
  version: 1;
  plans: Record<string, StoredPlan>;
}

let cachedRaw: string | null | undefined;
let cachedPlans: Record<string, StoredPlan> = {};
const listeners = new Set<() => void>();

function emitChange(): void {
  for (const listener of listeners) listener();
}

function parsePlans(raw: string | null): Record<string, StoredPlan> {
  if (!raw) return {};

  try {
    const parsed = JSON.parse(raw) as Partial<StoredPlans>;
    if (!parsed.plans || typeof parsed.plans !== "object") return {};

    const plans: Record<string, StoredPlan> = {};
    for (const [sessionId, entry] of Object.entries(parsed.plans)) {
      const candidate = entry as Partial<StoredPlan>;
      if (!candidate.plan || !candidate.plan.nodes || !candidate.plan.startNodeId) continue;
      plans[sessionId] = {
        plan: candidate.plan,
        updatedAt: typeof candidate.updatedAt === "number" ? candidate.updatedAt : 0,
      };
    }

    return plans;
  } catch {
    return {};
  }
}

function readPlans(): Record<string, StoredPlan> {
  if (typeof window === "undefined") return cachedPlans;

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return cachedPlans;
  }

  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedPlans = parsePlans(raw);
  }

  return cachedPlans;
}

function persistPlans(plans: Record<string, StoredPlan>): void {
  if (typeof window === "undefined") return;

  // Вытесняем самые старые планы, чтобы ключ не рос бесконечно.
  const entries = Object.entries(plans).sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const trimmed = Object.fromEntries(entries.slice(0, MAX_PLANS));
  const payload: StoredPlans = { version: 1, plans: trimmed };
  const raw = JSON.stringify(payload);

  try {
    window.localStorage.setItem(STORAGE_KEY, raw);
  } catch {
    // Квота: план останется в памяти до перезагрузки.
  }

  cachedRaw = raw;
  cachedPlans = trimmed;
  emitChange();
}

export function getWorkPlanSnapshot(sessionId: string): RealtimePlan | null {
  return readPlans()[sessionId]?.plan ?? null;
}

export function getServerWorkPlanSnapshot(): RealtimePlan | null {
  return null;
}

export function subscribeWorkPlan(listener: () => void): () => void {
  listeners.add(listener);

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== STORAGE_KEY) return;
    cachedRaw = undefined;
    listener();
  };

  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function save(sessionId: string, plan: RealtimePlan, now: number = Date.now()): RealtimePlan {
  persistPlans({ ...readPlans(), [sessionId]: { plan, updatedAt: now } });
  return plan;
}

/** Начинает новый план: предыдущий по этой сессии заменяется. */
export function startWorkPlan(
  sessionId: string,
  task: string,
  files: readonly string[] = [],
): RealtimePlan {
  return save(sessionId, buildWorkPlan({ task, files }));
}

/** Закрывает узел и активирует следующий. Возвращает новый план или null. */
export function advanceWorkPlan(
  sessionId: string,
  nodeId: string,
  wasSuccessful: boolean,
): RealtimePlan | null {
  const plan = getWorkPlanSnapshot(sessionId);
  if (!plan) return null;
  return save(sessionId, advancePlan(plan, nodeId, wasSuccessful));
}

/**
 * Ручная отметка узла: пользователь сам говорит, что шаг выполнен или упал.
 * Ошибка создаёт fix-ветку, чтобы таймлайн показал путь исправления.
 */
export function setWorkPlanNode(
  sessionId: string,
  nodeId: string,
  status: PlanNodeStatus,
): RealtimePlan | null {
  const plan = getWorkPlanSnapshot(sessionId);
  if (!plan) return null;
  if (status === "failed") return save(sessionId, failPlanNode(plan, nodeId));
  return save(sessionId, markPlanNode(plan, nodeId, status));
}

/** Закрывает fix-ветку: успех возвращает родительский шаг на основную линию. */
export function resolveWorkPlanBranch(
  sessionId: string,
  branchId: string,
  wasSuccessful: boolean,
): RealtimePlan | null {
  const plan = getWorkPlanSnapshot(sessionId);
  if (!plan) return null;
  return save(sessionId, resolvePlanBranch(plan, branchId, wasSuccessful));
}

export function clearWorkPlan(sessionId: string): void {
  const plans = { ...readPlans() };
  if (!(sessionId in plans)) return;
  delete plans[sessionId];
  persistPlans(plans);
}

/** Отпечаток для запроса: `null`, если плана нет. */
export function getWorkPlanDigest(sessionId: string): string | null {
  const plan = getWorkPlanSnapshot(sessionId);
  return plan ? planDigest(plan) : null;
}
