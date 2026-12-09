import Link from "next/link";
import { categoryLabels, severityLabels } from "@/content/tasks";
import type { Task, TaskSeverity } from "@/content/tasks/types";
import { cn } from "@/lib/utils";

const severityStyles: Record<TaskSeverity, string> = {
  critical: "border-destructive/40 text-destructive",
  major: "border-border text-foreground",
  minor: "border-border/60 text-muted-foreground",
};

export function TaskCard({ task }: { task: Task }) {
  return (
    <Link
      href={`/tasks/${task.id}`}
      className="group flex flex-col rounded-2xl border border-border/60 p-6 transition-colors hover:border-foreground/25"
    >
      <div className="flex items-center gap-2 text-xs">
        <span
          className={cn("rounded-full border px-2 py-0.5", severityStyles[task.severity])}
        >
          {severityLabels[task.severity]}
        </span>
        <span className="text-muted-foreground">{categoryLabels[task.category]}</span>
        <span className="ml-auto text-muted-foreground">{task.minutes} мин</span>
      </div>
      <h3 className="mt-4 font-medium group-hover:underline">{task.title}</h3>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{task.summary}</p>
    </Link>
  );
}
