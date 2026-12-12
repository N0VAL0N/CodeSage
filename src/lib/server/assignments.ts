import { and, count, desc, eq, inArray } from 'drizzle-orm';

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
import type { ClassRole } from '@/lib/classes/logic';
import type { AssignmentPolicy } from '@/lib/core/profiles/assignment';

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
  files: number;
  submittedAt: string;
}

export type AssignmentErrorCode = 'invalid' | 'not_found' | 'forbidden';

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
      .where(inArray(submissions.assignmentId, ids))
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
    return {
      ...summary,
      submitted: Boolean(own),
      submittedAt: own ? own.submittedAt.toISOString() : null,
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

/** Сдача работы: одна строка на студента, повторная сдача перезаписывает. */
export async function submitAssignment(
  userId: string,
  assignmentId: string,
  rawFiles: unknown,
): Promise<AssignmentSummary> {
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

  const db = getDb();
  const now = new Date();

  await db
    .insert(submissions)
    .values({
      assignmentId,
      studentId: userId,
      code: '',
      files: JSON.stringify(files.value),
      status: 'submitted',
      submittedAt: now,
    })
    .onConflictDoUpdate({
      target: [submissions.assignmentId, submissions.studentId],
      set: { files: JSON.stringify(files.value), status: 'submitted', submittedAt: now },
    });

  return { ...detail, submitted: true, submittedAt: now.toISOString() };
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
      submittedAt: submissions.submittedAt,
    })
    .from(submissions)
    .innerJoin(users, eq(submissions.studentId, users.id))
    .where(eq(submissions.assignmentId, assignmentId))
    .orderBy(desc(submissions.submittedAt));

  return rows.map((row) => ({
    id: row.id,
    studentId: row.studentId,
    studentName: row.studentName,
    studentEmail: row.studentEmail,
    status: row.status,
    files: parseFiles(row.files).length,
    submittedAt: row.submittedAt.toISOString(),
  }));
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
