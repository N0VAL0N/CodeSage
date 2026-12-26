import { redirect } from "next/navigation";

// Runtime-параметр и сессия: страница не должна prerender-иться.
export const instant = false;

/**
 * Старый адрес помощника преподавателя. Генератор теперь живёт прямо в форме
 * нового задания, поэтому ссылку не ломаем — переводим на конструктор.
 */
export default async function ClassAdminPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/classes/${id}/assignments/new`);
}
