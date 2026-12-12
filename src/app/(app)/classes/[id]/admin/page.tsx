import type { Metadata } from "next";

import { TeacherAssistant } from "@/components/classes/TeacherAssistant";

export const metadata: Metadata = {
  title: "Помощник преподавателя",
  description: "Генерация черновика задания и сохранение его в класс.",
};

// Страница класса зависит от runtime-параметра и сессии: статически её не
// prerender-им. Next 16 иначе блокирует сборку (cacheComponents).
export const instant = false;

export default async function ClassAdminPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TeacherAssistant classId={id} />;
}
