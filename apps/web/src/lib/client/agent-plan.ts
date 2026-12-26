import type { AgentPlanView } from '@/lib/core/agent/global-plan';
import type { AgentPlanResponse, ProjectEnvelope } from '@/types/api';

/**
 * Общий план агента на клиенте.
 *
 * Источник правды — KV на сервере (`/api/agent/plan`). Здесь только кэш
 * интерфейса: канвас должен открываться мгновенно, а перезагрузка вкладки не
 * должна показывать пустой план, пока идёт GET. План генерируется один раз;
 * `ensureAgentPlan` повторно модель не вызывает, если план уже есть.
 */

const STORAGE_KEY = 'codesage:agent-plans:v1';
const MAX_PLANS = 8;

interface StoredPlan {
  plan: AgentPlanView;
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
    if (!parsed.plans || typeof parsed.plans !== 'object') return {};

    const plans: Record<string, StoredPlan> = {};
    for (const [sessionId, entry] of Object.entries(parsed.plans)) {
      const candidate = entry as Partial<StoredPlan>;
      if (!candidate.plan || !Array.isArray(candidate.plan.steps)) continue;
      plans[sessionId] = {
        plan: candidate.plan,
        updatedAt: typeof candidate.updatedAt === 'number' ? candidate.updatedAt : 0,
      };
    }

    return plans;
  } catch {
    return {};
  }
}

function readPlans(): Record<string, StoredPlan> {
  if (typeof window === 'undefined') return cachedPlans;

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
  if (typeof window === 'undefined') return;

  const entries = Object.entries(plans).sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const trimmed = Object.fromEntries(entries.slice(0, MAX_PLANS));
  const raw = JSON.stringify({ version: 1, plans: trimmed } satisfies StoredPlans);

  try {
    window.localStorage.setItem(STORAGE_KEY, raw);
  } catch {
    // Квота: план останется в памяти до перезагрузки.
  }

  cachedRaw = raw;
  cachedPlans = trimmed;
  emitChange();
}

function savePlan(plan: AgentPlanView | null, sessionId: string): AgentPlanView | null {
  const plans = { ...readPlans() };

  if (!plan) {
    if (!(sessionId in plans)) return null;
    delete plans[sessionId];
    persistPlans(plans);
    return null;
  }

  plans[sessionId] = { plan, updatedAt: Date.now() };
  persistPlans(plans);
  return plan;
}

export function getAgentPlanSnapshot(sessionId: string): AgentPlanView | null {
  return readPlans()[sessionId]?.plan ?? null;
}

/** На сервере плана нет: гидратация начинается с пустого канваса. */
export function getServerAgentPlanSnapshot(): AgentPlanView | null {
  return null;
}

export function subscribeAgentPlan(listener: () => void): () => void {
  listeners.add(listener);

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== STORAGE_KEY) return;
    cachedRaw = undefined;
    listener();
  };

  window.addEventListener('storage', onStorage);

  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

async function postPlan(
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<AgentPlanResponse | null> {
  try {
    const response = await fetch('/api/agent/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });

    if (!response.ok) return null;
    return (await response.json()) as AgentPlanResponse;
  } catch {
    // Планировщик или KV недоступны — агент продолжает с локальным планом.
    return null;
  }
}

/** GET без генерации: план из KV или `null`, если его ещё нет. */
export async function loadAgentPlan(sessionId: string): Promise<AgentPlanView | null> {
  try {
    const response = await fetch(`/api/agent/plan?sessionId=${encodeURIComponent(sessionId)}`);
    if (!response.ok) return getAgentPlanSnapshot(sessionId);

    const data = (await response.json()) as AgentPlanResponse;
    return savePlan(data.plan, sessionId);
  } catch {
    return getAgentPlanSnapshot(sessionId);
  }
}

export interface EnsureAgentPlanInput {
  sessionId: string;
  task: string;
  project: ProjectEnvelope;
  assignmentId?: string;
}

/**
 * Просит сервер вернуть план задачи. Первый вызов генерирует его и пишет в KV,
 * повторные возвращают сохранённый документ, не тратя токены.
 */
export async function ensureAgentPlan(
  { sessionId, task, project, assignmentId }: EnsureAgentPlanInput,
  signal?: AbortSignal,
): Promise<AgentPlanView | null> {
  const data = await postPlan(
    {
      action: 'ensure',
      sessionId,
      task,
      project,
      ...(assignmentId ? { assignmentId } : {}),
    },
    signal,
  );

  if (!data?.plan) return getAgentPlanSnapshot(sessionId);
  return savePlan(data.plan, sessionId);
}

/** Закрывает шаг общего плана. Ошибка не должна ломать ход агента. */
export async function advanceAgentPlan(
  sessionId: string,
  stepId: string,
  result?: string | null,
): Promise<AgentPlanView | null> {
  const data = await postPlan({
    action: 'advance',
    sessionId,
    stepId,
    ...(typeof result === 'string' ? { result } : {}),
  });

  if (!data?.plan) return getAgentPlanSnapshot(sessionId);
  return savePlan(data.plan, sessionId);
}

/** Новая задача: сначала чистим локальный кэш, затем KV best-effort. */
export async function resetAgentPlan(sessionId: string): Promise<void> {
  savePlan(null, sessionId);
  await postPlan({ action: 'reset', sessionId });
}
