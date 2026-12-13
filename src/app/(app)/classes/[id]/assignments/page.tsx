import type { Metadata } from "next";

import { ClassAssignments } from "@/components/classes/ClassAssignments";

export const metadata: Metadata = {
  title: "Задания класса",
  description: "Полный список заданий учебной группы.",
};

export const instant = false;

export default async function ClassAssignmentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ClassAssignments classId={id} />;
}
