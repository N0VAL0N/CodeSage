"use client";

import { ChatComposer } from "@/components/chat/ChatComposer";
import { ChatMessages } from "@/components/chat/ChatMessages";
import { BudgetMeter } from "@/components/project/BudgetMeter";
import { DiffCard } from "@/components/project/DiffCard";
import { ToolApprovalList } from "@/components/project/ToolApprovalList";
import { UsageMeter } from "@/components/project/UsageMeter";
import type { AgentChatApi } from "@/hooks/use-agent-chat";
import { saveAgentSettings } from "@/lib/client/agent-settings";
import {
  getProfile,
  supportsAutonomy,
  type AssignmentPolicy,
  type ContourId,
} from "@/lib/core/profiles";
import type { PlanStep } from "@/lib/core/types";

const QUICK_TASKS = [
  "Что в этом проекте стоит улучшить в первую очередь? Предложи правку.",
  "Найди обработку ошибок и предложи минимальный патч.",
  "Обнови README: коротко опиши проект и как его запустить.",
] as const;

interface AgentPanelProps {
  chat: AgentChatApi;
  contour: ContourId;
  step: PlanStep | null;
  /** Открыть канвас плана: состояние плана живёт в хуке, показ — в ProjectSessionView. */
  onOpenPlan: () => void;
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
  onOpenPlan,
  assignment,
}: AgentPanelProps) {
  const profile = getProfile(contour);
  const canAutonomous = !assignment && supportsAutonomy(profile);

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border/60">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/60 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">Агент</h2>
          <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
            {profile.label} · инструментов {profile.tools.length} ·{" "}
            {chat.settings.autoApproveEdits
              ? "правки применяются сразу"
              : "правки подтверждает человек"}
            {canAutonomous && chat.settings.autonomous ? " · автономный режим" : ""}
            {assignment ? ` · задание: ${assignment.title}` : ""}
            {chat.memoryCount > 0 ? ` · память: ${chat.memoryCount} сообщ.` : ""}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {canAutonomous ? (
            <button
              type="button"
              aria-pressed={chat.settings.autonomous}
              onClick={() => saveAgentSettings({ autonomous: !chat.settings.autonomous })}
              title="Автономный режим: все шаги плана за один запуск"
              className={
                chat.settings.autonomous
                  ? "rounded-lg bg-foreground px-2 py-1 text-[11px] font-medium text-background transition-colors"
                  : "rounded-lg border border-border/60 px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              }
            >
              Автономный режим
            </button>
          ) : null}
          <button
            type="button"
            onClick={onOpenPlan}
            className="rounded-lg border border-border/60 px-2 py-1 text-[11px] font-medium transition-colors hover:bg-muted"
            title="План работы агента"
          >
            {chat.planLabel}
          </button>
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
              новая задача
            </button>
          ) : (
            <p className="text-[11px] text-muted-foreground">диффы применяются вручную</p>
          )}
        </div>
      </div>

      {chat.budget && !assignment ? (
        <BudgetMeter
          budget={chat.budget}
          note="Квота общая с наставником. Лимита шагов нет: работа идёт, пока хватает токенов."
          className="mx-4 mt-3"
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
        empty={
          <div className="space-y-3">
            <p className="text-sm leading-6 text-muted-foreground">
              {chat.settings.autoApproveEdits
                ? "Агент читает файлы, работает в терминале и git, а правки применяет в редактор по мере ответа — как Cline/Cursor. План работы — на кнопке «План»."
                : "Агент читает файлы, работает в терминале и git, но правки возвращает диффами: применить их или отклонить решаешь ты. План работы — на кнопке «План»."}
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
        <div className="space-y-2 border-t border-border/60 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium">
              Предложенные правки · {chat.summary.files.length} файл(ов), −{chat.summary.removed} +{chat.summary.added}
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
      ) : null}

      {chat.usageLog.length > 0 ? (
        <div className="border-t border-border/60 p-3">
          <UsageMeter totals={chat.totals} usageLog={chat.usageLog} isStreaming={chat.isRunning} />
        </div>
      ) : null}

      {chat.error ? (
        <p className="mx-4 mb-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs leading-5 text-destructive">
          {chat.error}
        </p>
      ) : null}

      <ToolApprovalList
        approvals={chat.approvals}
        onResolve={chat.resolveApproval}
        className="mx-4 mb-2 space-y-2"
      />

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
        footnote={
          step
            ? `контекст шага: ${step.title}${chat.planProgress ? ` · план ${chat.planProgress.done}/${chat.planProgress.total}` : ""}`
            : "без привязки к шагу"
        }
        submitLabel="Запустить"
        streamingLabel="работаю…"
      />
    </section>
  );
}

