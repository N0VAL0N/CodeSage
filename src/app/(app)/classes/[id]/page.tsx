import type { Metadata } from "next";

import { ClassDetail } from "@/components/classes/ClassDetail";

export const metadata: Metadata = {
  title: "Класс",
  description: "Задания, участники и отчёты учебной группы.",
};

// Страница зависит от runtime-параметра и сессии: статически её не prerender-им.
export const instant = false;

export default async function ClassPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ClassDetail classId={id} />;
}
