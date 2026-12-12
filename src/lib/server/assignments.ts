import { and, count, desc, eq, inArray, ne } from 'drizzle-orm';

import { getDb } from '@/db';
import { assignments, classMembers, classes, submissions, users } from '@/db/schema';
import {
  checkAssignmentFileAccess,
  parseAssignmentFiles,
  parseHiddenTests,
  validateAssignmentDescription,
  validateAssignmentTitle,
  type AssignmentFile,
  type HiddenTest,
} from '@/lib/classes/assignment-logic';
import {
  parseSubmissionReport,
  summarizeHiddenTests,
  type HiddenTestResult,
  type SubmissionReport,
} from '@/lib/classes/test-results';
import type { ClassRole } from '@/lib/classes/logic';
import type { AssignmentPolicy } from '@/lib/core/profiles/assignment';
import type { HiddenTestRun } from '@/lib/server/hidden-tests';

/**
 * Задания класса: Postgres.
 *
 * `neon-http` не умеет интерактивные транзакции, поэтому «создать задание» и
 * «сдать работу» — одиночные запросы. Сдача идемпотентна: уникальный индекс
 * (assignment_id, student_id) и `onConflictDoUpdate` перезаписывают решение,
 * а не плодят строки.
 *
 * Сквозное правило доступа: чужой класс неотличим от несуществующего задания —
 * иначе по коду ответа можно перебирать id. Скрытые тесты покидают сервер
 * только для преподавателя.
 */

export interface AssignmentSummary {
  id: string;
  classId: string;
  className: string;
  title: string;
  description: string | null;
  dueDate: string | null;
  allowCreateFiles: boolean;
  files: number;
  tests: number;
  role: ClassRole;
  /** Студент: сдавал ли он работу и когда. */
  submitted: boolean;
  submittedAt: string | null;
  /** Преподаватель: сколько работ сдано из числа студентов класса. */
  submittedCount?: number;
  students?: number;
  /** Студент: статус последней попытки — `passed`, `failed`, `submitted` или null. */
  lastStatus?: string | null;
}

export interface AssignmentDetail extends AssignmentSummary {
  starterFiles: AssignmentFile[];
  /** Только для преподавателя: студент этот список не получает. */
  hiddenTests?: HiddenTest[];
}

export interface SubmissionSummary {
  id: string;
  studentId: string;
  studentName: string | null;
  studentEmail: string;
  status: string;
  /** `false` только у попытки, где скрытые тесты не прошли. */
  passed: boolean;
  files: number;
  testsPassed: number;
  testsTotal: number;
  submittedAt: string;
}

export interface SubmissionReportDetail extends Omit<SubmissionSummary, 'files'> {
  files: AssignmentFile[];
  report: SubmissionReport;
}

export interface SubmissionOutcome extends Omit<AssignmentSummary, 'tests'> {
  status: string;
  passed: boolean;
  tests: HiddenTestResult[];
}

export type AssignmentErrorCode = 'invalid' | 'not_found' | 'forbidden' | 'unavailable';

export class AssignmentError extends Error {
  readonly code: AssignmentErrorCode;

  constructor(code: AssignmentErrorCode, message: string) {
    super(message);
    this.name = 'AssignmentError';
    this.code = code;
  }
}

function parseFiles(raw: string | null | undefined): AssignmentFile[] {
  try {
    const parsed = parseAssignmentFiles(JSON.parse(raw ?? '[]'));
    return parsed.ok ? parsed.value : [];
  } catch {
    return [];
  }
}

function parseTests(raw: string | null | undefined): HiddenTest[] {
  try {
    const parsed = parseHiddenTests(JSON.parse(raw ?? '[]'));
    return parsed.ok ? parsed.value : [];
  } catch {
    return [];
  }
}

function parseStoredReport(raw: string | null | undefined): SubmissionReport {
  try {
    return parseSubmissionReport(JSON.parse(raw ?? '{}')) ?? { tests: [] };
  } catch {
    return { tests: [] };
  }
}

/**
 * Скрытые тесты для исполнения. `getAssignment` отдаёт их только преподавателю,
 * а сдающему нужен сам прогон — читаем отдельным запросом после проверки членства.
 */
async function loadHiddenTests(assignmentId: string): Promise<HiddenTest[]> {
  const db = getDb();
  const [row] = await db
    .select({ hiddenTests: assignments.hiddenTests })
    .from(assignments)
    .where(eq(assignments.id, assignmentId))
    .limit(1);

  return parseTests(row?.hiddenTests);
}

function summaryOf(row: {
  id: string;
  classId: string;
  className: string;
  title: string;
  description: string | null;
  dueDate: Date | null;
  allowCreateFiles: boolean;
  starterFiles: string;
  hiddenTests: string;
  role: ClassRole;
}): AssignmentSummary {
  return {
    id: row.id,
    classId: row.classId,
    className: row.className,
    title: row.title,
    description: row.description,
    dueDate: row.dueDate ? row.dueDate.toISOString() : null,
    allowCreateFiles: row.allowCreateFiles,
    files: parseFiles(row.starterFiles).length,
    tests: parseTests(row.hiddenTests).length,
    role: row.role,
    submitted: false,
    submittedAt: null,
  };
}

async function classRole(userId: string, classId: string): Promise<ClassRole | null> {
  const db = getDb();
  const [row] = await db
    .select({ role: classMembers.role })
    .from(classMembers)
    .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, userId)))
    .limit(1);

  return row?.role ?? null;
}

/**
 * Задания всех моих классов (или одного класса).
 *
 * Число сдач и студентов считается двумя групповыми запросами, а не N+1:
 * список открывается на каждом заходе в `/classes`.
 */
export async function listMyAssignments(userId: string, classId?: string): Promise<AssignmentSummary[]> {
  const db = getDb();

  const rows = await db
    .select({
      id: assignments.id,
      classId: assignments.classId,
      className: classes.name,
      title: assignments.title,
      description: assignments.description,
      dueDate: assignments.dueDate,
      allowCreateFiles: assignments.allowCreateFiles,
      starterFiles: assignments.starterFiles,
      hiddenTests: assignments.hiddenTests,
      role: classMembers.role,
    })
    .from(assignments)
    .innerJoin(classes, eq(assignments.classId, classes.id))
    .innerJoin(
      classMembers,
      and(eq(classMembers.classId, classes.id), eq(classMembers.userId, userId)),
    )
    .where(classId ? eq(assignments.classId, classId) : undefined)
    .orderBy(desc(assignments.createdAt));

  if (rows.length === 0) return [];

  const ids = rows.map((row) => row.id);
  const classIds = [...new Set(rows.map((row) => row.classId))];

  const [mine, submissionCounts, studentCounts] = await Promise.all([
    db
      .select({
        assignmentId: submissions.assignmentId,
        status: submissions.status,
        submittedAt: submissions.submittedAt,
      })
      .from(submissions)
      .where(and(eq(submissions.studentId, userId), inArray(submissions.assignmentId, ids))),
    db
      .select({ assignmentId: submissions.assignmentId, total: count() })
      .from(submissions)
      .where(and(inArray(submissions.assignmentId, ids), ne(submissions.status, 'failed')))
      .groupBy(submissions.assignmentId),
    db
      .select({ classId: classMembers.classId, total: count() })
      .from(classMembers)
      .where(and(eq(classMembers.role, 'student'), inArray(classMembers.classId, classIds)))
      .groupBy(classMembers.classId),
  ]);

  const myByAssignment = new Map(mine.map((row) => [row.assignmentId, row]));
  const submittedByAssignment = new Map(
    submissionCounts.map((row) => [row.assignmentId, Number(row.total)]),
  );
  const studentsByClass = new Map(studentCounts.map((row) => [row.classId, Number(row.total)]));

  return rows.map((row) => {
    const summary = summaryOf(row);

    if (row.role === 'teacher') {
      return {
        ...summary,
        submittedCount: submittedByAssignment.get(row.id) ?? 0,
        students: studentsByClass.get(row.classId) ?? 0,
      };
    }

    const own = myByAssignment.get(row.id);
    const accepted = Boolean(own && own.status !== 'failed');

    return {
      ...summary,
      submitted: accepted,
      submittedAt: own ? own.submittedAt.toISOString() : null,
      lastStatus: own?.status ?? null,
    };
  });
}

export async function createAssignment(
  userId: string,
  input: {
    classId: string;
    title: string;
    description?: unknown;
    starterFiles?: unknown;
    hiddenTests?: unknown;
    allowCreateFiles?: unknown;
  },
): Promise<AssignmentSummary> {
  const role = await classRole(userId, input.classId);
  if (role !== 'teacher') {
    throw new AssignmentError('forbidden', 'Создавать задания может только преподаватель класса.');
  }

  const title = validateAssignmentTitle(input.title);
  if (!title.ok) throw new AssignmentError('invalid', title.error);

  const description = validateAssignmentDescription(
    typeof input.description === 'string' ? input.description : null,
  );
  if (!description.ok) throw new AssignmentError('invalid', description.error);

  const files = parseAssignmentFiles(input.starterFiles);
  if (!files.ok) throw new AssignmentError('invalid', files.error);

  const tests = parseHiddenTests(input.hiddenTests);
  if (!tests.ok) throw new AssignmentError('invalid', tests.error);

  const db = getDb();
  const [row] = await db
    .insert(assignments)
    .values({
      classId: input.classId,
      title: title.value,
      description: description.value,
      starterFiles: JSON.stringify(files.value),
      hiddenTests: JSON.stringify(tests.value),
      allowCreateFiles: input.allowCreateFiles === true,
    })
    .returning({
      id: assignments.id,
      classId: assignments.classId,
      title: assignments.title,
      description: assignments.description,
      dueDate: assignments.dueDate,
      allowCreateFiles: assignments.allowCreateFiles,
      starterFiles: assignments.starterFiles,
      hiddenTests: assignments.hiddenTests,
    });

  if (!row) throw new AssignmentError('invalid', 'Не удалось сохранить задание: попробуйте ещё раз.');

  const [className] = await db
    .select({ name: classes.name })
    .from(classes)
    .where(eq(classes.id, row.classId))
    .limit(1);

  return {
    ...summaryOf({ ...row, className: className?.name ?? 'Класс', role: 'teacher' }),
    submittedCount: 0,
    students: 0,
  };
}

/**
 * Задание для участника класса. Не-участник получает `not_found`:
 * по коду ответа нельзя понять, существует ли чужое задание.
 */
export async function getAssignment(userId: string, assignmentId: string): Promise<AssignmentDetail> {
  const db = getDb();
  const [row] = await db
    .select({
      id: assignments.id,
      classId: assignments.classId,
      className: classes.name,
      title: assignments.title,
      description: assignments.description,
      dueDate: assignments.dueDate,
      allowCreateFiles: assignments.allowCreateFiles,
      starterFiles: assignments.starterFiles,
      hiddenTests: assignments.hiddenTests,
      role: classMembers.role,
    })
    .from(assignments)
    .innerJoin(classes, eq(assignments.classId, classes.id))
    .innerJoin(
      classMembers,
      and(eq(classMembers.classId, classes.id), eq(classMembers.userId, userId)),
    )
    .where(eq(assignments.id, assignmentId))
    .limit(1);

  if (!row) throw new AssignmentError('not_found', 'Задание не найдено.');

  const detail: AssignmentDetail = {
    ...summaryOf(row),
    starterFiles: parseFiles(row.starterFiles),
  };

  // Скрытые тесты — только преподавателю: студенту они не уходят даже в JSON.
  if (row.role === 'teacher') detail.hiddenTests = parseTests(row.hiddenTests);

  return detail;
}

/**
 * Сдача работы: сначала скрытые тесты, потом запись.
 *
 * Прогон идёт до `INSERT`: сдача с проваленными тестами сохраняется как
 * `failed` (преподаватель видит попытку и отчёт), но не считается сданной.
 * Ошибка самого проверщика — `unavailable` и 503: это не вина студента.
 */
export async function submitAssignment(
  userId: string,
  assignmentId: string,
  rawFiles: unknown,
  rawReport?: unknown,
): Promise<SubmissionOutcome> {
  const detail = await getAssignment(userId, assignmentId);

  if (detail.role !== 'student') {
    throw new AssignmentError('forbidden', 'Сдавать задание может только студент класса.');
  }

  const files = parseAssignmentFiles(rawFiles);
  if (!files.ok) throw new AssignmentError('invalid', files.error);
  if (files.value.length === 0) {
    throw new AssignmentError('invalid', 'Пустая сдача: в проекте нет файлов задания.');
  }

  // Сдавать можно только файлы задания; новые файлы — если преподаватель разрешил.
  const scope = {
    allowCreateFiles: detail.allowCreateFiles,
    allowedPaths: detail.starterFiles.map((file) => file.path),
  };

  for (const file of files.value) {
    if (checkAssignmentFileAccess(file.path, scope, 'write').ok) continue;
    if (detail.allowCreateFiles && checkAssignmentFileAccess(file.path, scope, 'create').ok) continue;
    throw new AssignmentError('invalid', `Файл ${file.path} не входит в задание.`);
  }

  const tests = await loadHiddenTests(assignmentId);
  let outcome: HiddenTestRun;

  try {
    // Ленивый импорт: проверщик тянет esbuild-wasm. Агент и список заданий
    // импортируют этот модуль, но им esbuild не нужен и он не должен попадать
    // в их serverless-функции.
    const { runHiddenTests } = await import('@/lib/server/hidden-tests');
    outcome = await runHiddenTests(files.value, tests);
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'HiddenTestRunnerError') {
      throw new AssignmentError('unavailable', error.message);
    }
    if (error instanceof Error && /hidden-tests|esbuild-wasm|Cannot find module/i.test(error.message)) {
      throw new AssignmentError(
        'unavailable',
        'Проверка скрытых тестов недоступна: сервер не смог загрузить esbuild-wasm.',
      );
    }
    throw error;
  }

  const now = new Date();
  const status = outcome.tests.length === 0 ? 'submitted' : outcome.passed ? 'passed' : 'failed';
  const passed = status !== 'failed';

  const clientReport = parseSubmissionReport(rawReport) ?? { source: 'client' as const };
  const report: SubmissionReport = {
    ...clientReport,
    tests: outcome.tests,
    checkedAt: now.toISOString(),
    source: 'server',
  };
  // Заметку о сборке пишет только сервер: клиентская не должна попасть к преподавателю.
  if (outcome.notes.length > 0) report.note = outcome.notes.join('\n');
  else delete report.note;

  const serializedFiles = JSON.stringify(files.value);

  const db = getDb();

  await db
    .insert(submissions)
    .values({
      assignmentId,
      studentId: userId,
      code: '',
      files: serializedFiles,
      report: JSON.stringify(report),
      status,
      submittedAt: now,
    })
    .onConflictDoUpdate({
      target: [submissions.assignmentId, submissions.studentId],
      set: {
        files: serializedFiles,
        report: JSON.stringify(report),
        status,
        submittedAt: now,
      },
    });

  return {
    ...detail,
    submitted: passed,
    submittedAt: now.toISOString(),
    lastStatus: status,
    status,
    passed,
    tests: outcome.tests,
  };
}

/** Работы по заданию — только преподавателю класса. */
export async function listSubmissions(
  userId: string,
  assignmentId: string,
): Promise<SubmissionSummary[]> {
  const detail = await getAssignment(userId, assignmentId);
  if (detail.role !== 'teacher') {
    throw new AssignmentError('forbidden', 'Список работ видит только преподаватель класса.');
  }

  const db = getDb();
  const rows = await db
    .select({
      id: submissions.id,
      studentId: submissions.studentId,
      studentName: users.name,
      studentEmail: users.email,
      status: submissions.status,
      files: submissions.files,
      report: submissions.report,
      submittedAt: submissions.submittedAt,
    })
    .from(submissions)
    .innerJoin(users, eq(submissions.studentId, users.id))
    .where(eq(submissions.assignmentId, assignmentId))
    .orderBy(desc(submissions.submittedAt));

  return rows.map((row) => {
    const report = parseStoredReport(row.report);
    const summary = summarizeHiddenTests(report.tests);

    return {
      id: row.id,
      studentId: row.studentId,
      studentName: row.studentName,
      studentEmail: row.studentEmail,
      status: row.status,
      passed: row.status !== 'failed',
      files: parseFiles(row.files).length,
      testsPassed: summary.passed,
      testsTotal: summary.total,
      submittedAt: row.submittedAt.toISOString(),
    };
  });
}

/** Полный отчёт по одной сдаче — только преподавателю класса. */
export async function getSubmissionReport(
  userId: string,
  assignmentId: string,
  submissionId: string,
): Promise<SubmissionReportDetail> {
  const detail = await getAssignment(userId, assignmentId);
  if (detail.role !== 'teacher') {
    throw new AssignmentError('forbidden', 'Отчёт видит только преподаватель класса.');
  }

  const db = getDb();
  const [row] = await db
    .select({
      id: submissions.id,
      studentId: submissions.studentId,
      studentName: users.name,
      studentEmail: users.email,
      status: submissions.status,
      files: submissions.files,
      report: submissions.report,
      submittedAt: submissions.submittedAt,
    })
    .from(submissions)
    .innerJoin(users, eq(submissions.studentId, users.id))
    .where(and(eq(submissions.id, submissionId), eq(submissions.assignmentId, assignmentId)))
    .limit(1);

  if (!row) throw new AssignmentError('not_found', 'Сдача не найдена.');

  const report = parseStoredReport(row.report);
  const summary = summarizeHiddenTests(report.tests);

  return {
    id: row.id,
    studentId: row.studentId,
    studentName: row.studentName,
    studentEmail: row.studentEmail,
    status: row.status,
    passed: row.status !== 'failed',
    files: parseFiles(row.files),
    testsPassed: summary.passed,
    testsTotal: summary.total,
    submittedAt: row.submittedAt.toISOString(),
    report,
  };
}

/**
 * Политика задания для агента: заголовок, разрешение на файлы и список путей.
 * Проверка членства здесь же — режим задания нельзя включить на чужой класс.
 */
export async function loadAssignmentForAgent(
  userId: string,
  assignmentId: string,
): Promise<{ title: string; description: string | null; policy: AssignmentPolicy }> {
  const detail = await getAssignment(userId, assignmentId);

  return {
    title: detail.title,
    description: detail.description,
    policy: {
      id: detail.id,
      title: detail.title,
      description: detail.description,
      allowCreateFiles: detail.allowCreateFiles,
      allowedPaths: detail.starterFiles.map((file) => file.path),
    },
  };
}
