import type {
  SubmissionEventEntry,
  SubmissionMentorSummary,
  SubmissionRequestEntry,
  SubmissionUsage,
} from '@/lib/classes/test-results';

/**
 * Что ИИ сделал в этой сессии — для отчёта преподавателю.
 *
 * В «Разработке» это агент: запросы, ответы и шаги инструментов. В режиме
 * задания агента нет (`isTutorOnlyContext`), там работает наставник — его
 * запросы, ответы, расход токенов и уровень подсказки пишутся в тот же отчёт.
 * План живёт в `work-plan.ts`, а запросы и шаги нигде не сохранялись: они были
 * только в React-состоянии панели чата. Держим их в localStorage рядом с
 * сессией, чтобы сдача могла приложить отчёт, даже если вкладку перезагрузили.
 * Это не телеметрия и не источник правды: сервер нормализует данные и всё равно
 * исполняет тесты сам.
 */

const STORAGE_KEY = 'codesage:agent-reports:v1';
const MAX_TURNS = 20;
const MAX_EVENTS = 120;

interface StoredReport {
  requests: SubmissionRequestEntry[];
  events: SubmissionEventEntry[];
  usage: SubmissionUsage;
  /** Наставник: попытка на шаге, уровень подсказки. Агент его не пишет. */
  mentor: SubmissionMentorSummary | null;
  updatedAt: number;
}

interface StoredReports {
  version: 1;
  reports: Record<string, StoredReport>;
}

let cachedRaw: string | null | undefined;
let cachedReports: Record<string, StoredReport> = {};

function emptyUsage(): SubmissionUsage {
  return { promptTokens: 0, completionTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0 };
}

function parseMentor(value: unknown): SubmissionMentorSummary | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Partial<SubmissionMentorSummary>;

  return {
    stepId: typeof raw.stepId === 'string' && raw.stepId.length > 0 ? raw.stepId : null,
    attempts: Math.max(0, Number(raw.attempts) || 0),
    hintLevel: Math.max(0, Number(raw.hintLevel) || 0),
    hint: typeof raw.hint === 'string' ? raw.hint : null,
    exhausted: raw.exhausted === true,
  };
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
        mentor: parseMentor(entry.mentor),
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
}

export interface AgentTurnInput {
  request: string;
  response: string;
  events?: SubmissionEventEntry[];
  usage?: Partial<SubmissionUsage> | null;
  rejected?: boolean;
}

/** Ход диалога с наставником: та же запись плюс попытка на шаге. */
export interface MentorTurnInput {
  request: string;
  response: string;
  usage?: Partial<SubmissionUsage> | null;
  attempt?: SubmissionMentorSummary | null;
}

function emptyReport(): StoredReport {
  return { requests: [], events: [], usage: emptyUsage(), mentor: null, updatedAt: 0 };
}

function writeTurn(
  sessionId: string,
  previous: StoredReport,
  input: { request: string; response: string; events?: SubmissionEventEntry[]; usage?: Partial<SubmissionUsage> | null; mentor?: SubmissionMentorSummary | null },
  now: number,
): void {
  const reports = readReports();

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
      mentor: input.mentor ?? previous.mentor,
      updatedAt: now,
    },
  });
}

/** Добавляет ход диалога с агентом и шаги инструментов в отчёт сессии. */
export function appendAgentTurn(sessionId: string, input: AgentTurnInput): void {
  const now = Date.now();
  const previous = readReports()[sessionId] ?? emptyReport();
  writeTurn(sessionId, previous, input, now);
}

/**
 * Добавляет ход диалога с наставником (режим задания, агента там нет) и его
 * последнюю попытку на шаге: преподаватель видит, сколько подсказок получил
 * студент и на каком уровне.
 */
export function appendMentorTurn(sessionId: string, input: MentorTurnInput): void {
  const now = Date.now();
  const previous = readReports()[sessionId] ?? emptyReport();

  writeTurn(
    sessionId,
    previous,
    {
      request: input.request,
      response: input.response,
      usage: input.usage,
      mentor: input.attempt ?? previous.mentor,
    },
    now,
  );
}

export interface AgentReportSnapshot {
  requests: SubmissionRequestEntry[];
  events: SubmissionEventEntry[];
  usage: SubmissionUsage;
  /** Наставник: последняя попытка на шаге. `null` — наставник ещё не отвечал. */
  mentor: SubmissionMentorSummary | null;
}

export function getAgentReportSnapshot(sessionId: string): AgentReportSnapshot {
  const report = readReports()[sessionId];

  return {
    requests: report?.requests ?? [],
    events: report?.events ?? [],
    usage: report?.usage ?? emptyUsage(),
    mentor: report?.mentor ?? null,
  };
}


