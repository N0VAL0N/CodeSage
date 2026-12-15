/**
 * Дашборд преподавателя: чистые метрики из уже прочитанных данных БД.
 *
 * Ничего не хардкодим: числа, проценты и пустые состояния считаются из
 * студентов, заданий и сдач класса. Если данных нет, производные проценты
 * равны `null` — интерфейс показывает пустое состояние, а не «0% успеха».
 */

export interface DashboardClassInfo {
  id: string;
  name: string;
  description: string | null;
  inviteCode: string;
  role: 'teacher' | 'student';
  members: number;
  joinedAt: string;
}

export interface DashboardStudent {
  id: string;
  name: string | null;
  email: string;
}

export interface DashboardSubmission {
  assignmentId: string;
  studentId: string;
  submissionId: string;
  status: string;
  passed: boolean;
  submittedAt: string;
  testsPassed: number;
  testsTotal: number;
  attempts: number;
}

export interface DashboardAssignment {
  id: string;
  title: string;
  stack: string;
  files: number;
  tests: number;
  allowMultipleSubmissions: boolean;
  submissions: readonly DashboardSubmission[];
}

export interface ClassDashboardInput {
  class: DashboardClassInfo;
  students: readonly DashboardStudent[];
  assignments: readonly DashboardAssignment[];
}

export interface ClassDashboardMetrics {
  students: number;
  assignments: number;
  submissions: number;
  accepted: number;
  failed: number;
  awaiting: number;
  totalCells: number;
  submissionRate: number | null;
  acceptanceRate: number | null;
  testsPassed: number;
  testsTotal: number;
  testsRate: number | null;
  averageAttempts: number | null;
}

export interface DashboardAssignmentRow {
  id: string;
  title: string;
  stack: string;
  files: number;
  tests: number;
  allowMultipleSubmissions: boolean;
  students: number;
  submitted: number;
  accepted: number;
  failed: number;
  awaiting: number;
  passRate: number | null;
}

export interface DashboardStudentRow {
  id: string;
  name: string | null;
  email: string;
  submitted: number;
  accepted: number;
  failed: number;
  awaiting: number;
  lastSubmittedAt: string | null;
}

export interface DashboardRecentSubmission {
  assignmentId: string;
  assignmentTitle: string;
  studentId: string;
  studentName: string | null;
  studentEmail: string;
  status: string;
  passed: boolean;
  testsPassed: number;
  testsTotal: number;
  submittedAt: string;
}

export interface ClassDashboard {
  class: DashboardClassInfo;
  metrics: ClassDashboardMetrics;
  assignments: DashboardAssignmentRow[];
  students: DashboardStudentRow[];
  recent: DashboardRecentSubmission[];
}

function percent(part: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round((part / total) * 100);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function buildClassDashboard(input: ClassDashboardInput): ClassDashboard {
  const { class: classInfo, students, assignments } = input;
  const knownStudents = new Map(students.map((student) => [student.id, student]));
  const assignmentsById = new Map(assignments.map((assignment) => [assignment.id, assignment]));

  const assignmentRows: DashboardAssignmentRow[] = assignments.map((assignment) => {
    const submissions = assignment.submissions.filter((item) => knownStudents.has(item.studentId));
    const accepted = submissions.filter((item) => item.passed).length;
    const failed = submissions.length - accepted;

    return {
      id: assignment.id,
      title: assignment.title,
      stack: assignment.stack,
      files: assignment.files,
      tests: assignment.tests,
      allowMultipleSubmissions: assignment.allowMultipleSubmissions,
      students: students.length,
      submitted: submissions.length,
      accepted,
      failed,
      awaiting: Math.max(students.length - submissions.length, 0),
      passRate: percent(accepted, submissions.length),
    };
  });

  const studentRows: DashboardStudentRow[] = students.map((student) => {
    const submissions = assignments.flatMap((assignment) =>
      assignment.submissions.filter((item) => item.studentId === student.id),
    );
    const accepted = submissions.filter((item) => item.passed).length;
    const failed = submissions.length - accepted;
    const lastSubmittedAt =
      submissions
        .map((item) => item.submittedAt)
        .sort((left, right) => right.localeCompare(left))[0] ?? null;

    return {
      id: student.id,
      name: student.name,
      email: student.email,
      submitted: submissions.length,
      accepted,
      failed,
      awaiting: Math.max(assignments.length - submissions.length, 0),
      lastSubmittedAt,
    };
  });

  const allSubmissions = assignments.flatMap((assignment) =>
    assignment.submissions.filter((item) => knownStudents.has(item.studentId)),
  );
  const accepted = allSubmissions.filter((item) => item.passed).length;
  const testsPassed = allSubmissions.reduce((sum, item) => sum + item.testsPassed, 0);
  const testsTotal = allSubmissions.reduce((sum, item) => sum + item.testsTotal, 0);
  const totalCells = students.length * assignments.length;

  const recent = [...allSubmissions]
    .sort((left, right) => right.submittedAt.localeCompare(left.submittedAt))
    .slice(0, 8)
    .map((submission): DashboardRecentSubmission => {
      const assignment = assignmentsById.get(submission.assignmentId);
      const student = knownStudents.get(submission.studentId);

      return {
        assignmentId: submission.assignmentId,
        assignmentTitle: assignment?.title ?? '—',
        studentId: submission.studentId,
        studentName: student?.name ?? null,
        studentEmail: student?.email ?? '—',
        status: submission.status,
        passed: submission.passed,
        testsPassed: submission.testsPassed,
        testsTotal: submission.testsTotal,
        submittedAt: submission.submittedAt,
      };
    });

  return {
    class: classInfo,
    metrics: {
      students: students.length,
      assignments: assignments.length,
      submissions: allSubmissions.length,
      accepted,
      failed: allSubmissions.length - accepted,
      awaiting: Math.max(totalCells - allSubmissions.length, 0),
      totalCells,
      submissionRate: percent(allSubmissions.length, totalCells),
      acceptanceRate: percent(accepted, allSubmissions.length),
      testsPassed,
      testsTotal,
      testsRate: percent(testsPassed, testsTotal),
      averageAttempts:
        allSubmissions.length > 0
          ? round2(
              allSubmissions.reduce((sum, item) => sum + item.attempts, 0) /
                allSubmissions.length,
            )
          : null,
    },
    assignments: assignmentRows,
    students: studentRows,
    recent,
  };
}

