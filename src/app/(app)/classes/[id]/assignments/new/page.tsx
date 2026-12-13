import type { Metadata } from "next";

import { AssignmentComposer } from "@/components/classes/AssignmentComposer";

export const metadata: Metadata = {
  title: "Новое задание",
  description: "Конструктор задания: стек, стартовый код, скрытые тесты и агент-генератор.",
};

export const instant = false;

export default async function NewAssignmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AssignmentComposer classId={id} />;
}
