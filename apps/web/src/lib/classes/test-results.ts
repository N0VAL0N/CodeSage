import type { RealtimePlan } from '@/lib/core/agent/planner';
import type { AntiCheatSummary } from '@/lib/classes/anti-cheat';

/**
 * Отчёт по сдаче задания: данные без БД, сети и Node.
 *
 * В режиме задания агента нет (`isTutorOnlyContext`), поэтому работу студента
 * ведёт наставник: его диалог, расход токенов и уровень подсказки — это и есть
 * «как студент шёл к решению». Сервер добавляет результаты скрытых тестов,
 * преподаватель читает всё это в одном JSON. Поля ограничены и нормализованы
 * здесь, а не в роуте: доверять клиентскому отчёту как источнику правды
 * нельзя, но и потерять его целиком из-за одного лишнего поля тоже неправильно.
 */

export type HiddenTestStatus = 'passed' | 'failed';

export interface HiddenTestResult {
  name: string;
  status: HiddenTestStatus;
  message?: string;
  durationMs?: number;
}

export interface SubmissionRequestEntry {
  role: 'user' | 'assistant';
  text: string;
  at?: number;
}

export interface SubmissionEventEntry {
  name: string;
  detail?: string;
}

export interface SubmissionUsage {
  promptTokens: number;
  completionTokens: number;
  cacheHitTokens: number;
  cacheMissTokens: number;
}

export interface SubmissionAttempt {
  at: string;
  status: string;
  testsPassed: number;
  testsTotal: number;
  files: number;
}

/** Что наставник выдал на шаге: сколько попыток и какой уровень подсказки. */
export interface SubmissionMentorSummary {
  stepId: string | null;
  attempts: number;
  hintLevel: number;
  /** Текст последней подсказки наставника (обрезан). */
  hint: string | null;
  /** Лимит подсказок на этот шаг исчерпан — дальше наставник даёт готовый код. */
  exhausted: boolean;
}

export interface SubmissionReport {
  /** План наставника на момент сдачи: узлы, статусы и инструкции. */
  plan?: RealtimePlan | null;
  /** Запросы студента и ответы наставника по порядку. */
  requests?: SubmissionRequestEntry[];
  /** Шаги инструментов. В учебном контуре их нет — поле остаётся для старых отчётов. */
  events?: SubmissionEventEntry[];
  /** Расход токенов за сессию. */
  usage?: SubmissionUsage;
  /** Последняя попытка на шаге наставника: уровень подсказки и её исчерпание. */
  mentor?: SubmissionMentorSummary;
  /** Результаты скрытых тестов. Источник правды — сервер. */
  tests?: HiddenTestResult[];
  /** История сдач: сервер дописывает каждую попытку, клиент её не присылает. */
  attempts?: SubmissionAttempt[];
  /** Сигналы анти-чита: время работы, вставки и копирования. */
  antiCheat?: AntiCheatSummary;
  checkedAt?: string;
  source?: 'client' | 'server';
  /** Пояснения сервера: например, какие модули не собрались. */
  note?: string;
}

const SUBMISSION_MAX_REQUESTS = 40;
const SUBMISSION_MAX_EVENTS = 120;
const SUBMISSION_MAX_TEXT = 4_000;
const SUBMISSION_MAX_MESSAGE = 800;

const PLAN_STATUSES = ['pending', 'active', 'done', 'failed'] as const;

function asText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function asCount(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
}

function parsePlan(value: unknown): RealtimePlan | null {
  if (typeof value !== 'object' || value === null) return null;

  const raw = value as { nodes?: unknown; startNodeId?: unknown };
  if (typeof raw.startNodeId !== 'string' || typeof raw.nodes !== 'object' || raw.nodes === null) {
    return null;
  }

  const nodes: RealtimePlan['nodes'] = {};
  const entries = Object.entries(raw.nodes as Record<string, unknown>).slice(0, 20);

  for (const [id, candidate] of entries) {
    if (typeof candidate !== 'object' || candidate === null) continue;

    const node = candidate as Record<string, unknown>;
    const status = PLAN_STATUSES.find((item) => item === node.status);
    if (!status) continue;

    nodes[id] = {
      id,
      title: asText(node.title, 120) || id,
      instruction: asText(node.instruction, SUBMISSION_MAX_TEXT),
      files: Array.isArray(node.files)
        ? node.files.filter((path): path is string => typeof path === 'string').slice(0, 20)
        : [],
      status,
      ...(typeof node.onSuccess === 'string' ? { onSuccess: node.onSuccess } : {}),
      ...(typeof node.onFailure === 'string' ? { onFailure: node.onFailure } : {}),
    };
  }

  if (Object.keys(nodes).length === 0) return null;

  return { startNodeId: raw.startNodeId, nodes };
}


function parseRequests(value: unknown): SubmissionRequestEntry[] {
  if (!Array.isArray(value)) return [];

  return value
    .slice(-SUBMISSION_MAX_REQUESTS)
    .flatMap((item): SubmissionRequestEntry[] => {
      if (typeof item !== 'object' || item === null) return [];
      const entry = item as Record<string, unknown>;
      const role = entry.role === 'user' || entry.role === 'assistant' ? entry.role : null;
      const text = asText(entry.text, SUBMISSION_MAX_TEXT);
      if (!role || text.length === 0) return [];

      return [
        {
          role,
          text,
          ...(typeof entry.at === 'number' && Number.isFinite(entry.at) ? { at: entry.at } : {}),
        },
      ];
    });
}

function parseEvents(value: unknown): SubmissionEventEntry[] {
  if (!Array.isArray(value)) return [];

  return value
    .slice(-SUBMISSION_MAX_EVENTS)
    .flatMap((item): SubmissionEventEntry[] => {
      if (typeof item !== 'object' || item === null) return [];
      const entry = item as Record<string, unknown>;
      const name = asText(entry.name, 120);
      if (name.length === 0) return [];

      return [
        {
          name,
          ...(typeof entry.detail === 'string' ? { detail: entry.detail.slice(0, 1_000) } : {}),
        },
      ];
    });
}

function parseUsage(value: unknown): SubmissionUsage | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const raw = value as Record<string, unknown>;

  return {
    promptTokens: asCount(raw.promptTokens),
    completionTokens: asCount(raw.completionTokens),
    cacheHitTokens: asCount(raw.cacheHitTokens),
    cacheMissTokens: asCount(raw.cacheMissTokens),
  };
}

function parseAttempts(value: unknown): SubmissionAttempt[] {
  if (!Array.isArray(value)) return [];

  return value
    .slice(-20)
    .flatMap((item): SubmissionAttempt[] => {
      if (typeof item !== 'object' || item === null) return [];
      const entry = item as Record<string, unknown>;
      const at = asText(entry.at, 40);
      const status = asText(entry.status, 40);
      if (!at || !status) return [];

      return [
        {
          at,
          status,
          testsPassed: asCount(entry.testsPassed),
          testsTotal: asCount(entry.testsTotal),
          files: asCount(entry.files),
        },
      ];
    });
}

function parseMentor(value: unknown): SubmissionMentorSummary | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const raw = value as Record<string, unknown>;

  return {
    stepId: typeof raw.stepId === 'string' && raw.stepId.length > 0 ? raw.stepId.slice(0, 120) : null,
    attempts: asCount(raw.attempts),
    hintLevel: asCount(raw.hintLevel),
    hint: typeof raw.hint === 'string' ? raw.hint.slice(0, SUBMISSION_MAX_MESSAGE) : null,
    exhausted: raw.exhausted === true,
  };
}

function parseAntiCheat(value: unknown): AntiCheatSummary | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const raw = value as Record<string, unknown>;

  const reasons = Array.isArray(raw.reasons)
    ? raw.reasons.filter((reason): reason is string => typeof reason === 'string').slice(0, 10)
    : [];

  return {
    startedAt: asText(raw.startedAt, 40),
    elapsedMs: asCount(raw.elapsedMs),
    pasteCount: asCount(raw.pasteCount),
    pasteChars: asCount(raw.pasteChars),
    copyCount: asCount(raw.copyCount),
    suspicious: raw.suspicious === true,
    reasons,
  };
}

function parseTests(value: unknown): HiddenTestResult[] {
  if (!Array.isArray(value)) return [];

  return value
    .slice(0, 20)
    .flatMap((item): HiddenTestResult[] => {
      if (typeof item !== 'object' || item === null) return [];
      const entry = item as Record<string, unknown>;
      const status = entry.status === 'passed' || entry.status === 'failed' ? entry.status : null;
      const name = asText(entry.name, 120);
      if (!status || name.length === 0) return [];

      return [
        {
          name,
          status,
          ...(typeof entry.message === 'string'
            ? { message: entry.message.slice(0, SUBMISSION_MAX_MESSAGE) }
            : {}),
          ...(typeof entry.durationMs === 'number' && Number.isFinite(entry.durationMs)
            ? { durationMs: Math.max(0, Math.round(entry.durationMs)) }
            : {}),
        },
      ];
    });
}

/** Нормализует клиентский отчёт: лишние поля отбрасываются, строки обрезаются. */
export function parseSubmissionReport(input: unknown): SubmissionReport | null {
  if (typeof input !== 'object' || input === null) return null;

  const raw = input as Record<string, unknown>;
  const report: SubmissionReport = {
    source: raw.source === 'server' ? 'server' : 'client',
  };

  const plan = parsePlan(raw.plan);
  if (plan) report.plan = plan;

  const requests = parseRequests(raw.requests);
  if (requests.length > 0) report.requests = requests;

  const events = parseEvents(raw.events);
  if (events.length > 0) report.events = events;

  const usage = parseUsage(raw.usage);
  if (usage) report.usage = usage;

  const tests = parseTests(raw.tests);
  if (tests.length > 0) report.tests = tests;

  const attempts = parseAttempts(raw.attempts);
  if (attempts.length > 0) report.attempts = attempts;

  const antiCheat = parseAntiCheat(raw.antiCheat);
  if (antiCheat) report.antiCheat = antiCheat;

  const mentor = parseMentor(raw.mentor);
  if (mentor) report.mentor = mentor;

  if (typeof raw.checkedAt === 'string') report.checkedAt = raw.checkedAt.slice(0, 40);
  if (typeof raw.note === 'string' && raw.note.trim().length > 0) {
    report.note = raw.note.slice(0, SUBMISSION_MAX_TEXT);
  }

  return report;
}

export interface TestSummary {
  total: number;
  passed: number;
  failed: number;
}

export function summarizeHiddenTests(tests: readonly HiddenTestResult[] | undefined): TestSummary {
  const list = tests ?? [];

  return {
    total: list.length,
    passed: list.filter((test) => test.status === 'passed').length,
    failed: list.filter((test) => test.status === 'failed').length,
  };
}

/** Первая ошибка — для сообщения студенту; код теста при этом не раскрывается. */
export function firstTestFailure(tests: readonly HiddenTestResult[] | undefined): string | null {
  const failed = (tests ?? []).find((test) => test.status === 'failed');
  if (!failed) return null;

  const detail = failed.message?.trim();
  return detail ? `Тест «${failed.name}»: ${detail}` : `Тест «${failed.name}» не прошёл.`;
}
