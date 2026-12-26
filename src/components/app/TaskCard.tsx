import { Check } from "lucide-react";
import Link from "next/link";
import { categoryLabels, severityLabels, taskXp, type TaskSummary } from "@/content/tasks";
import type { TaskSeverity } from "@/content/tasks/types";
import { cn } from "@/lib/utils";

const severityStyles: Record<TaskSeverity, string> = {
  critical: "border-destructive/40 text-destructive",
  major: "border-border text-foreground",
  minor: "border-border/60 text-muted-foreground",
};

interface TaskCardProps {
  task: TaskSummary;
  /** Задача уже решена: все проверки зелёные и XP начислен. */
  solved?: boolean;
}

export function TaskCard({ task, solved = false }: TaskCardProps) {
  return (
    <Link
      href={`/tasks/${task.id}`}
      aria-label={`${task.title}${solved ? " — решено" : ""}`}
      className={cn(
        "group flex flex-col rounded-2xl border p-5 transition-colors",
        solved
          ? "border-border/40 bg-muted/20 hover:border-foreground/20"
          : "border-border/60 hover:border-foreground/25 hover:bg-muted/20",
      )}
    >
      <div className="flex items-center gap-2 text-xs">
        <span className={cn("rounded-full border px-2 py-0.5", severityStyles[task.severity])}>
          {severityLabels[task.severity]}
        </span>
        <span className="text-muted-foreground">{categoryLabels[task.category]}</span>
        <span className="ml-auto font-mono text-[11px] text-muted-foreground">
          {task.minutes} мин
        </span>
      </div>

      <h3 className="mt-4 font-medium text-balance group-hover:underline">{task.title}</h3>
      <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{task.summary}</p>

      <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/60 pt-3 text-xs">
        <span className="font-mono text-[11px] text-muted-foreground">
          {taskXp(task.severity)} XP
        </span>
        {solved ? (
          <span className="inline-flex items-center gap-1.5 text-[11px] text-success">
            <Check aria-hidden className="size-3.5" />
            решено
          </span>
        ) : (
          <span className="text-[11px] text-muted-foreground transition-colors group-hover:text-foreground">
            Открыть →
          </span>
        )}
      </div>
    </Link>
  );
}
