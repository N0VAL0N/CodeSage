"use client";

import { Zap } from "lucide-react";

import { ChatComposer } from "@/components/chat/ChatComposer";
import { ChatMessages } from "@/components/chat/ChatMessages";
import { BudgetMeter } from "@/components/project/BudgetMeter";
import { DiffCard } from "@/components/project/DiffCard";
import { ToolApprovalList } from "@/components/project/ToolApprovalList";
import { UsageMeter } from "@/components/project/UsageMeter";
import type { AgentChatApi } from "@/hooks/use-agent-chat";
import { saveAgentSettings } from "@/lib/client/agent-settings";
import { filesLabel } from "@/lib/client/plural";
import {
  cacheHitRate,
  estimateCostUsd,
  formatPercent,
  formatTokens,
  formatUsd,
} from "@/lib/client/usage";
import {
  getProfile,
  supportsAutonomy,
  type AssignmentPolicy,
  type ContourId,
} from "@/lib/core/profiles";
import type { PlanStep } from "@/lib/core/types";
import { cn } from "@/lib/utils";

const QUICK_TASKS = [
  "Что в этом проекте стоит улучшить в первую очередь? Предложи правку.",
  "Найди обработку ошибок и предложи минимальный патч.",
  "Обнови README: коротко опиши проект и как его запустить.",
] as const;

interface AgentPanelProps {
  chat: AgentChatApi;
  contour: ContourId;
  step: PlanStep | null;
  /** Переключить правую панель на вкладку «Изменения» после применённых правок. */
  onOpenChanges?: () => void;
  /** Режим задания класса: границы файлов и запрет оффтопа. */
  assignment?: AssignmentPolicy;
}

/**
 * Агент с инструментами (файлы, терминал, git) поверх той же песочницы, что и
 * наставник. Состояние живёт в `useAgentChat`, поэтому минималистичный режим
 * показывает тот же диалог без копирования логики.
 */
export function AgentPanel({
  chat,
  contour,
  step,
  onOpenChanges,
  assignment,
}: AgentPanelProps) {
  const profile = getProfile(contour);
  const canAutonomous = !assignment && supportsAutonomy(profile);
  const autonomousActive = canAutonomous && chat.settings.autonomous;
  const appliedFiles = new Set(
    chat.patches
      .filter((entry) => entry.status === "applied")
      .map((entry) => entry.view.filePath),
  ).size;
  const totalTokens = chat.totals.promptTokens + chat.totals.completionTokens;

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border/60">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-sm font-semibold">Агент</h2>
          <span
            className="truncate text-[11px] text-muted-foreground"
            title={`${profile.label} · инструментов ${profile.tools.length} · ${
              chat.settings.autoApproveEdits
                ? "правки применяются сразу"
                : "правки подтверждает человек"
            }${chat.memoryCount > 0 ? ` · память: ${chat.memoryCount} сообщ.` : ""}`}
          >
            {profile.label}
            {canAutonomous && chat.settings.autonomous ? " · автономно" : ""}
            {assignment ? ` · ${assignment.title}` : ""}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canAutonomous ? (
            <button
              type="button"
              aria-pressed={chat.settings.autonomous}
              onClick={() => saveAgentSettings({ autonomous: !chat.settings.autonomous })}
              title="Автономный режим: все шаги плана за один запуск"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                chat.settings.autonomous
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-primary/40 bg-primary/10 text-foreground hover:bg-primary/15",
              )}
            >
              <Zap className="size-3.5" aria-hidden="true" />
              Автономный режим
            </button>
          ) : null}
          {!chat.isRunning && chat.lastPrompt && chat.items.length > 0 ? (
            <button
              type="button"
              onClick={() => void chat.submit(chat.lastPrompt ?? "")}
              className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              повторить
            </button>
          ) : null}
          {chat.items.length > 0 ? (
            <button
              type="button"
              onClick={chat.reset}
              className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Новый чат
            </button>
          ) : null}
        </div>
      </div>

      {chat.budget && !assignment ? (
        <BudgetMeter
          budget={chat.budget}
          note="Общая квота с наставником."
          className="mx-4 mt-2"
        />
      ) : null}

      {assignment ? (
        <p className="mx-4 mt-3 rounded-lg border border-border/60 bg-muted px-3 py-2 text-[11px] leading-5 text-muted-foreground">
          Режим задания: только файлы задания{assignment.allowCreateFiles ? "" : ", новые файлы запрещены"}.
          Токены не списываются — подписка «вуз/школа» покрывает работы над заданиями.
        </p>
      ) : null}

      <ChatMessages
        items={chat.items}
        onSuggestion={(prompt) => {
          if (!chat.isRunning) void chat.submit(prompt);
        }}
        empty={
          <div className="space-y-2.5">
            <p className="text-sm leading-6 text-muted-foreground">
              {chat.settings.autoApproveEdits
                ? "Опишите задачу — агент прочитает файлы, выполнит шаги и сразу применит правки в редакторе."
                : "Опишите задачу — агент вернёт диффы, а примените их вы."}
            </p>
            <div className="flex flex-wrap gap-2">
              {QUICK_TASKS.map((task) => (
                <button
                  key={task}
                  type="button"
                  onClick={() => void chat.submit(task)}
                  disabled={chat.isRunning}
                  className="rounded-full border border-border/60 px-3 py-1 text-left text-[11px] leading-5 text-muted-foreground transition-colors hover:border-border hover:text-foreground disabled:opacity-50"
                >
                  {task}
                </button>
              ))}
            </div>
          </div>
        }
      />

      {chat.patches.length > 0 ? (
        autonomousActive || chat.pendingCount === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-4 py-2 text-[11px]">
            <span className="text-muted-foreground">
              Применено {filesLabel(appliedFiles)}
            </span>
            {onOpenChanges ? (
              <button
                type="button"
                onClick={onOpenChanges}
                className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
              >
                открыть в «Изменениях»
              </button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-2 border-t border-border/60 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium">
                Предложенные правки · {filesLabel(chat.summary.files.length)}, −{chat.summary.removed} +{chat.summary.added}
              </p>
              <button
                type="button"
                onClick={() => void chat.applyAll()}
                disabled={chat.pendingCount === 0}
                className="text-[11px] text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-40"
              >
                Применить все{chat.pendingCount > 0 ? ` (${chat.pendingCount})` : ""}
              </button>
            </div>

            <div className="max-h-72 space-y-2 overflow-auto pr-1">
              {chat.patches.map((entry) => (
                <DiffCard
                  key={entry.view.id}
                  view={entry.view}
                  status={entry.status}
                  error={entry.error}
                  disabled={chat.isRunning}
                  onApply={(view) => void chat.apply(view)}
                  onReject={chat.reject}
                />
              ))}
            </div>
          </div>
        )
      ) : null}

      {chat.usageLog.length > 0 ? (
        <details className="border-t border-border/60 px-4 py-2 text-[11px] text-muted-foreground">
          <summary className="cursor-pointer select-none font-mono">
            Токены {formatTokens(totalTokens)} · кэш {formatPercent(cacheHitRate(chat.totals))} ·{" "}
            {formatUsd(estimateCostUsd(chat.totals))}
          </summary>
          <div className="mt-2">
            <UsageMeter totals={chat.totals} usageLog={chat.usageLog} isStreaming={chat.isRunning} />
          </div>
        </details>
      ) : null}

      {chat.error ? (
        <p className="mx-4 mb-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs leading-5 text-destructive">
          {chat.error}
        </p>
      ) : null}

      {!autonomousActive ? (
        <ToolApprovalList
          approvals={chat.approvals}
          onResolve={chat.resolveApproval}
          className="mx-4 mb-2 space-y-2"
        />
      ) : null}

      <ChatComposer
        value={chat.draft}
        onChange={chat.setDraft}
        onSubmit={() => void chat.submit(chat.draft)}
        streaming={chat.isRunning}
        onStop={chat.stop}
        placeholder={
          chat.settings.autoApproveEdits
            ? "Что сделать в проекте? Правки появятся в редакторе сразу."
            : "Что сделать в проекте? Агент вернёт диффы — применишь сам."
        }
        footnote={step ? `контекст шага: ${step.title}` : "без привязки к шагу"}
        submitLabel="Запустить"
        streamingLabel="работаю…"
      />
    </section>
  );
}

