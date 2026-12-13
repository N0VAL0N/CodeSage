import type { Metadata } from "next";

import { ClassReports } from "@/components/classes/ClassReports";

export const metadata: Metadata = {
  title: "Отчёты класса",
  description: "Сдачи студентов по заданиям класса и полные отчёты преподавателю.",
};

export const instant = false;

export default async function ClassReportsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ClassReports classId={id} />;
}
