import type { Metadata } from "next";

import { GeneratedTaskWorkspace } from "@/components/app/GeneratedTaskWorkspace";

export const metadata: Metadata = {
  title: "Сгенерированная задача — песочница",
  description: "Личная практика: сгенерированная задача открывается в песочнице CodeSage.",
};

/** Задача живёт в localStorage: `params` нужны только клиенту после гидратации. */
export const instant = false;

type GeneratedSolvePageProps = {
  params: Promise<{ id: string }>;
};

export default async function GeneratedSolvePage({ params }: GeneratedSolvePageProps) {
  const { id } = await params;

  return <GeneratedTaskWorkspace taskId={id} />;
}
