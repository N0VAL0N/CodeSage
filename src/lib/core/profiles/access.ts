import type { ContourId } from './types';

/**
 * Где агент недоступен и остаётся только наставник.
 *
 * Учебный контур `learn_with_teacher` и режим задания класса — это один и тот
 * же запрет: студент не должен получить вкладку «Агент» и платный агентский
 * роут в обход наставника. Проверка живёт в ядре, чтобы её использовали и UI,
 * и серверные route handlers.
 */
export interface TutorOnlyContext {
  contour?: ContourId | null;
  /** Клиент знает про активное задание булевым флагом. */
  assignment?: boolean;
  /** Сервер получает id задания и не доверяет клиентскому флагу. */
  assignmentId?: string | null;
}

export const TUTOR_ONLY_MESSAGE =
  'В учебном режиме доступен только наставник: агент отключён.';

export function isTutorOnlyContext({
  contour,
  assignment,
  assignmentId,
}: TutorOnlyContext): boolean {
  if (contour === 'learn_with_teacher') return true;
  if (assignment === true) return true;
  return typeof assignmentId === 'string' && assignmentId.trim().length > 0;
}

export function isAgentAvailable(context: TutorOnlyContext): boolean {
  return !isTutorOnlyContext(context);
}
