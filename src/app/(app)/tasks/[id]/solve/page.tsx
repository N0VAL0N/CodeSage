import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TaskWorkspace } from "@/components/app/TaskWorkspace";
import { getTask, tasks } from "@/content/tasks";

type SolvePageProps = {
  params: Promise<{ id: string }>;
};

export function generateStaticParams() {
  return tasks.map((task) => ({ id: task.id }));
}

export async function generateMetadata({ params }: SolvePageProps): Promise<Metadata> {
  const { id } = await params;
  const task = getTask(id);

  return {
    title: task ? `${task.title} — песочница` : "Песочница",
  };
}

export default async function SolveTaskPage({ params }: SolvePageProps) {
  const { id } = await params;
  const task = getTask(id);

  if (!task) {
    notFound();
  }

  return <TaskWorkspace taskId={task.id} />;
}
