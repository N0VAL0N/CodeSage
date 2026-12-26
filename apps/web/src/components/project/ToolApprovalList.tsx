"use client";

import type { AgentApprovalRequest } from "@/hooks/use-agent-chat";

interface ToolApprovalListProps {
  approvals: readonly AgentApprovalRequest[];
  onResolve: (id: string, allow: boolean) => void;
  className?: string;
}

const ARGS_PREVIEW_LIMIT = 1200;

function formatArgs(args: Record<string, unknown>): string {
  let rendered: string;
  try {
    rendered = JSON.stringify(args, null, 2);
  } catch {
    rendered = String(args);
  }

  if (rendered.length <= ARGS_PREVIEW_LIMIT) return rendered;
  return `${rendered.slice(0, ARGS_PREVIEW_LIMIT)}\n… ещё ${rendered.length - ARGS_PREVIEW_LIMIT} символов`;
}

/**
 * Подтверждение вызова инструмента, который пользователь не разрешил
 * выполнять автоматически (настройки агента в /settings).
 */
export function ToolApprovalList({ approvals, onResolve, className }: ToolApprovalListProps) {
  if (approvals.length === 0) return null;

  return (
    <div aria-live="polite" className={className}>
      {approvals.map((approval) => (
        <section
          key={approval.id}
          aria-label={`Подтверждение ${approval.name}`}
          className="rounded-xl border border-border/60 bg-muted/30 p-3"
        >
          <p className="text-xs font-medium">
            Агент просит выполнить <span className="font-mono">{approval.name}</span>
          </p>
          <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
            Разрешить этот вызов? Автоподтверждение можно включить в настройках агента.
          </p>
          <pre className="mt-2 max-h-36 overflow-auto rounded-lg border border-border/50 bg-background px-2.5 py-2 font-mono text-[10px] leading-4 text-muted-foreground">
            {formatArgs(approval.args)}
          </pre>
          <div className="mt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => onResolve(approval.id, false)}
              className="text-[11px] text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
            >
              Отклонить
            </button>
            <button
              type="button"
              onClick={() => onResolve(approval.id, true)}
              className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground transition-opacity"
            >
              Разрешить
            </button>
          </div>
        </section>
      ))}
    </div>
  );
}
