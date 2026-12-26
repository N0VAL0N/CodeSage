import { describe, expect, it } from 'vitest';

import {
  buildClassDashboard,
  type ClassDashboardInput,
  type DashboardAssignment,
  type DashboardStudent,
  type DashboardSubmission,
} from '../dashboard';

const CLASS_INFO: ClassDashboardInput['class'] = {
  id: 'class-1',
  name: 'ИУ-21',
  description: 'Вечерняя группа',
  inviteCode: 'ABCD2345',
  role: 'teacher',
  members: 3,
  joinedAt: '2026-12-01T10:00:00.000Z',
};

const STUDENTS: DashboardStudent[] = [
  { id: 's1', name: 'Анна', email: 'anna@example.com' },
  { id: 's2', name: null, email: 'boris@example.com' },
  { id: 's3', name: 'Вера', email: 'vera@example.com' },
];

function submission(
  overrides: Partial<DashboardSubmission> &
    Pick<DashboardSubmission, 'assignmentId' | 'studentId' | 'submissionId'>,
): DashboardSubmission {
  return {
    status: 'passed',
    passed: true,
    submittedAt: '2026-12-10T10:00:00.000Z',
    testsPassed: 1,
    testsTotal: 1,
    attempts: 1,
    ...overrides,
  };
}

function assignment(
  overrides: Partial<DashboardAssignment> & Pick<DashboardAssignment, 'id' | 'title'>,
): DashboardAssignment {
  return {
    stack: 'typescript',
    files: 2,
    tests: 2,
    allowMultipleSubmissions: false,
    submissions: [],
    ...overrides,
  };
}

describe('buildClassDashboard', () => {
  it('пустой класс показывает пустые состояния, а не нулевые проценты', () => {
    const dashboard = buildClassDashboard({
      class: { ...CLASS_INFO, members: 1 },
      students: [],
      assignments: [],
    });

    expect(dashboard.metrics).toMatchObject({
      students: 0,
      assignments: 0,
      submissions: 0,
      accepted: 0,
      failed: 0,
      awaiting: 0,
      totalCells: 0,
      submissionRate: null,
      acceptanceRate: null,
      testsRate: null,
      averageAttempts: null,
    });
    expect(dashboard.assignments).toEqual([]);
    expect(dashboard.students).toEqual([]);
    expect(dashboard.recent).toEqual([]);
  });

  it('считает метрики, задания и студентов из сдач', () => {
    const dashboard = buildClassDashboard({
      class: CLASS_INFO,
      students: STUDENTS,
      assignments: [
        assignment({
          id: 'a1',
          title: 'Корзина',
          submissions: [
            submission({
              assignmentId: 'a1',
              studentId: 's1',
              submissionId: 'sub-1',
              submittedAt: '2026-12-10T10:00:00.000Z',
              testsPassed: 2,
              testsTotal: 2,
              attempts: 1,
            }),
            submission({
              assignmentId: 'a1',
              studentId: 's2',
              submissionId: 'sub-2',
              status: 'failed',
              passed: false,
              submittedAt: '2026-12-11T10:00:00.000Z',
              testsPassed: 1,
              testsTotal: 2,
              attempts: 3,
            }),
          ],
        }),
        assignment({
          id: 'a2',
          title: 'Форма',
          allowMultipleSubmissions: true,
          submissions: [
            submission({
              assignmentId: 'a2',
              studentId: 's1',
              submissionId: 'sub-3',
              status: 'submitted',
              passed: true,
              submittedAt: '2026-12-12T10:00:00.000Z',
              testsPassed: 0,
              testsTotal: 0,
              attempts: 1,
            }),
            submission({
              assignmentId: 'a2',
              studentId: 's3',
              submissionId: 'sub-4',
              submittedAt: '2026-12-09T10:00:00.000Z',
              testsPassed: 1,
              testsTotal: 1,
              attempts: 2,
            }),
          ],
        }),
      ],
    });

    expect(dashboard.metrics).toEqual({
      students: 3,
      assignments: 2,
      submissions: 4,
      accepted: 3,
      failed: 1,
      awaiting: 2,
      totalCells: 6,
      submissionRate: 67,
      acceptanceRate: 75,
      testsPassed: 4,
      testsTotal: 5,
      testsRate: 80,
      averageAttempts: 1.75,
    });

    expect(dashboard.assignments).toEqual([
      {
        id: 'a1',
        title: 'Корзина',
        stack: 'typescript',
        files: 2,
        tests: 2,
        allowMultipleSubmissions: false,
        students: 3,
        submitted: 2,
        accepted: 1,
        failed: 1,
        awaiting: 1,
        passRate: 50,
      },
      expect.objectContaining({
        id: 'a2',
        submitted: 2,
        accepted: 2,
        failed: 0,
        awaiting: 1,
        passRate: 100,
      }),
    ]);

    expect(dashboard.students).toEqual([
      {
        id: 's1',
        name: 'Анна',
        email: 'anna@example.com',
        submitted: 2,
        accepted: 2,
        failed: 0,
        awaiting: 0,
        lastSubmittedAt: '2026-12-12T10:00:00.000Z',
      },
      {
        id: 's2',
        name: null,
        email: 'boris@example.com',
        submitted: 1,
        accepted: 0,
        failed: 1,
        awaiting: 1,
        lastSubmittedAt: '2026-12-11T10:00:00.000Z',
      },
      {
        id: 's3',
        name: 'Вера',
        email: 'vera@example.com',
        submitted: 1,
        accepted: 1,
        failed: 0,
        awaiting: 1,
        lastSubmittedAt: '2026-12-09T10:00:00.000Z',
      },
    ]);
  });


  it('сортирует последние сдачи по времени и не считает чужих студентов', () => {
    const dashboard = buildClassDashboard({
      class: CLASS_INFO,
      students: [STUDENTS[0]],
      assignments: [
        assignment({
          id: 'a1',
          title: 'Корзина',
          submissions: [
            submission({
              assignmentId: 'a1',
              studentId: 's1',
              submissionId: 'old',
              submittedAt: '2026-12-01T10:00:00.000Z',
            }),
            submission({
              assignmentId: 'a1',
              studentId: 'ghost',
              submissionId: 'ghost-sub',
              submittedAt: '2026-12-20T10:00:00.000Z',
            }),
          ],
        }),
      ],
    });

    expect(dashboard.metrics.submissions).toBe(1);
    expect(dashboard.metrics.awaiting).toBe(0);
    expect(dashboard.recent).toHaveLength(1);
    expect(dashboard.recent[0]).toMatchObject({
      studentId: 's1',
      studentName: 'Анна',
      assignmentTitle: 'Корзина',
      submittedAt: '2026-12-01T10:00:00.000Z',
    });
  });
});

