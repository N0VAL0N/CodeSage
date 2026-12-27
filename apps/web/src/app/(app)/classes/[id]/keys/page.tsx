import type { Metadata } from "next";

import { ClassKeys } from "@/components/classes/ClassKeys";

export const metadata: Metadata = {
  title: "Ключи учеников",
  description: "Личные ключи учеников класса: имя, код и остаток мест лицензии.",
};

export const instant = false;

export default async function ClassKeysPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ClassKeys classId={id} />;
}
