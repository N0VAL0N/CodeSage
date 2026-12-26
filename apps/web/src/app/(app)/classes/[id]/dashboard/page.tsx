import type { Metadata } from "next";

import { ClassDashboard } from "@/components/classes/ClassDashboard";

export const metadata: Metadata = {
  title: "Мои классы",
  description: "Дашборд преподавателя: студенты, задания, сдачи и отчёты класса.",
};

export const instant = false;

export default async function ClassDashboardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ClassDashboard classId={id} />;
}
