import type {
  SubmissionEventEntry,
  SubmissionRequestEntry,
  SubmissionUsage,
} from '@/lib/classes/test-results';

/**
 * Что агент сделал в этой сессии — для отчёта преподавателю.
 *
 * План уже живёт в `work-plan.ts`, а вот запросы и шаги инструментов нигде не
 * сохранялись: они были только в React-состоянии `AgentPanel`. Держим их в
 * localStorage рядом с сессией, чтобы сдача могла приложить отчёт, даже если
 * вкладку перезагрузили. Это не телеметрия и не источник правды: сервер
 * нормализует данные и всё равно исполняет тесты сам.
 */

const STORAGE_KEY = 'codesage:agent-reports:v1';
const MAX_TURNS = 20;
const MAX_EVENTS = 120;

interface StoredReport {
  requests: SubmissionRequestEntry[];
  events: SubmissionEventEntry[];
  usage: SubmissionUsage;
  updatedAt: number;
}

interface StoredReports {
  version: 1;
  reports: Record<string, StoredReport>;
}

let cachedRaw: string | null | undefined;
let cachedReports: Record<string, StoredReport> = {};
const listeners = new Set<() => void>();

function emitChange(): void {
  for (const listener of listeners) listener();
}

function emptyUsage(): SubmissionUsage {
  return { promptTokens: 0, completionTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0 };
}

function parseReports(raw: string | null): Record<string, StoredReport> {
  if (!raw) return {};

  try {
    const parsed = JSON.parse(raw) as Partial<StoredReports>;
    if (!parsed.reports || typeof parsed.reports !== 'object') return {};

    const reports: Record<string, StoredReport> = {};
    for (const [sessionId, value] of Object.entries(parsed.reports)) {
      const entry = value as Partial<StoredReport>;
      const usage = entry.usage ?? emptyUsage();

      reports[sessionId] = {
        requests: Array.isArray(entry.requests) ? entry.requests : [],
        events: Array.isArray(entry.events) ? entry.events : [],
        usage: {
          promptTokens: Number(usage.promptTokens) || 0,
          completionTokens: Number(usage.completionTokens) || 0,
          cacheHitTokens: Number(usage.cacheHitTokens) || 0,
          cacheMissTokens: Number(usage.cacheMissTokens) || 0,
        },
        updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : 0,
      };
    }

    return reports;
  } catch {
    return {};
  }
}

function readReports(): Record<string, StoredReport> {
  if (typeof window === 'undefined') return cachedReports;

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return cachedReports;
  }

  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedReports = parseReports(raw);
  }

  return cachedReports;
}

function persist(reports: Record<string, StoredReport>): void {
  if (typeof window === 'undefined') return;

  // Храним только последние 8 сессий: это отчёт по текущей работе, не архив.
  const entries = Object.entries(reports).sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const trimmed = Object.fromEntries(entries.slice(0, 8));
  const payload: StoredReports = { version: 1, reports: trimmed };
  const raw = JSON.stringify(payload);

  try {
    window.localStorage.setItem(STORAGE_KEY, raw);
  } catch {
    // Переполнение localStorage не должно ломать сдачу: отчёт останется в памяти.
  }

  cachedRaw = raw;
  cachedReports = trimmed;
  emitChange();
}

export interface AgentTurnInput {
  request: string;
  response: string;
  events?: SubmissionEventEntry[];
  usage?: Partial<SubmissionUsage> | null;
  rejected?: boolean;
}

/** Добавляет ход диалога и шаги инструментов в отчёт сессии. */
export function appendAgentTurn(sessionId: string, input: AgentTurnInput): void {
  const now = Date.now();
  const reports = readReports();
  const previous = reports[sessionId] ?? {
    requests: [],
    events: [],
    usage: emptyUsage(),
    updatedAt: 0,
  };

  const requests: SubmissionRequestEntry[] = [
    ...previous.requests,
    { role: "user" as const, text: input.request.slice(0, 4_000), at: now },
    { role: "assistant" as const, text: input.response.slice(0, 4_000), at: now },
  ].slice(-MAX_TURNS * 2);

  const events: SubmissionEventEntry[] = [...previous.events, ...(input.events ?? [])].slice(-MAX_EVENTS);
  const usage: SubmissionUsage = {
    promptTokens: previous.usage.promptTokens + Math.max(0, Number(input.usage?.promptTokens) || 0),
    completionTokens:
      previous.usage.completionTokens + Math.max(0, Number(input.usage?.completionTokens) || 0),
    cacheHitTokens:
      previous.usage.cacheHitTokens + Math.max(0, Number(input.usage?.cacheHitTokens) || 0),
    cacheMissTokens:
      previous.usage.cacheMissTokens + Math.max(0, Number(input.usage?.cacheMissTokens) || 0),
  };

  persist({
    ...reports,
    [sessionId]: {
      requests,
      events,
      usage,
      updatedAt: now,
    },
  });
}

export interface AgentReportSnapshot {
  requests: SubmissionRequestEntry[];
  events: SubmissionEventEntry[];
  usage: SubmissionUsage;
}

export function getAgentReportSnapshot(sessionId: string): AgentReportSnapshot {
  const report = readReports()[sessionId];

  return {
    requests: report?.requests ?? [],
    events: report?.events ?? [],
    usage: report?.usage ?? emptyUsage(),
  };
}

export function clearAgentReport(sessionId: string): void {
  const reports = { ...readReports() };
  if (!(sessionId in reports)) return;
  delete reports[sessionId];
  persist(reports);
}

export function subscribeAgentReport(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
