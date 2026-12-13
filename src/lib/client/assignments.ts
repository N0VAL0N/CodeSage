import type { ClassSummary } from '@/lib/client/classes';

/** Клиентский вид задания: сервер уже решил, что можно показывать этой роли. */
export interface AssignmentItem {
  id: string;
  classId: string;
  className: string;
  title: string;
  description: string | null;
  dueDate: string | null;
  stack: 'javascript' | 'typescript' | 'react';
  allowCreateFiles: boolean;
  allowMultipleSubmissions: boolean;
  files: number;
  tests: number;
  role: 'teacher' | 'student';
  submitted: boolean;
  submittedAt: string | null;
  locked?: boolean;
  lastStatus?: string | null;
  submittedCount?: number;
  students?: number;
}

export interface StarterFile {
  path: string;
  content: string;
}

export interface AssignmentDetail extends AssignmentItem {
  starterFiles: StarterFile[];
}

export interface ClassLoad {
  state: 'ready' | 'guest' | 'error';
  item: ClassSummary | null;
  error: string | null;
}

export async function fetchClass(classId: string): Promise<ClassLoad> {
  try {
    const response = await fetch(`/api/classes/${classId}`, { cache: 'no-store' });
    if (response.status === 401) return { state: 'guest', item: null, error: null };

    const data = (await response.json()) as { class?: ClassSummary; error?: string };
    if (!response.ok || !data.class) {
      return {
        state: 'error',
        item: null,
        error: data.error ?? 'Не удалось загрузить класс.',
      };
    }

    return { state: 'ready', item: data.class, error: null };
  } catch {
    return { state: 'error', item: null, error: 'Сеть недоступна: проверьте соединение.' };
  }
}

export async function fetchAssignments(classId?: string): Promise<{
  state: 'ready' | 'guest' | 'error';
  items: AssignmentItem[];
  error: string | null;
}> {
  const query = classId ? `?classId=${encodeURIComponent(classId)}` : '';

  try {
    const response = await fetch(`/api/assignments${query}`, { cache: 'no-store' });
    if (response.status === 401) return { state: 'guest', items: [], error: null };

    const data = (await response.json()) as { assignments?: AssignmentItem[]; error?: string };
    if (!response.ok) {
      return {
        state: 'error',
        items: [],
        error: data.error ?? 'Не удалось загрузить задания.',
      };
    }

    return { state: 'ready', items: data.assignments ?? [], error: null };
  } catch {
    return { state: 'error', items: [], error: 'Сеть недоступна: проверьте соединение.' };
  }
}

export const STACK_LABEL: Record<AssignmentItem['stack'], string> = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  react: 'React',
};
