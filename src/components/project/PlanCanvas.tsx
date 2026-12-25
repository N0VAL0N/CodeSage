"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";

import {
  advanceAgentPlan,
  getAgentPlanSnapshot,
  getServerAgentPlanSnapshot,
  loadAgentPlan,
  subscribeAgentPlan,
} from "@/lib/client/agent-plan";
import {
  advanceWorkPlan,
  getServerWorkPlanSnapshot,
  getWorkPlanDigest,
  getWorkPlanSnapshot,
  resolveWorkPlanBranch,
  setWorkPlanNode,
  subscribeWorkPlan,
} from "@/lib/client/work-plan";
import {
  buildPlanTimeline,
  planProgressOf,
  type PlanNodeStatus,
  type PlanTimelineCard,
} from "@/lib/core/agent/planner";
import { cn } from "@/lib/utils";

interface PlanCanvasProps {
  sessionId: string;
  onClose: () => void;
}

const STATUS_LABEL: Record<PlanNodeStatus, string> = {
  pending: "ожидает",
  active: "в работе",
  done: "готово",
  failed: "ошибка",
};

const STATUS_MARK: Record<PlanNodeStatus, string> = {
  pending: "○",
  active: "◐",
  done: "✓",
  failed: "✕",
};

const STATUS_CARD: Record<PlanNodeStatus, string> = {
  done: "border-success/55",
  failed: "border-destructive/60",
  active: "border-foreground/35 shadow-[0_12px_32px_-28px_var(--timeline-line)]",
  pending: "border-[var(--timeline-border)]",
};

const STATUS_BADGE: Record<PlanNodeStatus, string> = {
  done: "border-success/50 text-success",
  failed: "border-destructive/50 text-destructive",
  active: "border-foreground/35 text-foreground",
  pending: "border-[var(--timeline-border)] text-muted-foreground",
};

const STATUS_DOT: Record<PlanNodeStatus, string> = {
  done: "border-success bg-success",
  failed: "border-destructive bg-destructive",
  active: "border-foreground bg-background",
  pending: "border-[var(--timeline-line)] bg-[var(--timeline-card)]",
};

function ActionButton({
  children,
  onClick,
  muted = false,
}: {
  children: ReactNode;
  onClick: () => void;
  muted?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-lg border px-2.5 py-1 text-[11px] transition-colors",
        muted
          ? "border-border/60 text-muted-foreground hover:bg-muted hover:text-foreground"
          : "border-foreground/30 bg-foreground text-background hover:bg-foreground/85",
      )}
    >
      {children}
    </button>
  );
}

function TimelineCard({
  card,
  branch = false,
  onDone,
  onFail,
  onFixResolved,
  onFixFailed,
  onRetryFix,
}: {
  card: PlanTimelineCard;
  branch?: boolean;
  onDone?: () => void;
  onFail?: () => void;
  onFixResolved?: () => void;
  onFixFailed?: () => void;
  onRetryFix?: () => void;
}) {
  return (
    <article
      className={cn(
        "relative rounded-2xl border p-3 transition-colors",
        branch ? "bg-[var(--timeline-branch-bg)]" : "bg-[var(--timeline-card)]",
        STATUS_CARD[card.status],
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            {branch ? "fix-ветка" : card.kind === "fix" ? "fix" : "шаг"}
          </p>
          <h3 className="mt-1 text-sm font-semibold leading-5">{card.title}</h3>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide",
            STATUS_BADGE[card.status],
          )}
        >
          <span aria-hidden="true">{STATUS_MARK[card.status]}</span>
          {STATUS_LABEL[card.status]}
        </span>
      </div>

      <p className="mt-2 line-clamp-3 text-xs leading-5 text-muted-foreground">{card.instruction}</p>

      {card.files.length > 0 ? (
        <p className="mt-2 truncate font-mono text-[10px] text-muted-foreground/80">
          файлы: {card.files.join(", ")}
        </p>
      ) : null}

      {branch && card.status === "active" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <ActionButton onClick={() => onFixResolved?.()}>Исправлено</ActionButton>
          <ActionButton muted onClick={() => onFixFailed?.()}>
            Не помогло
          </ActionButton>
        </div>
      ) : null}

      {branch && card.status === "failed" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <ActionButton onClick={() => onRetryFix?.()}>Повторить fix</ActionButton>
        </div>
      ) : null}

      {branch && card.status === "done" ? (
        <p className="mt-3 font-mono text-[10px] leading-4 text-muted-foreground">
          возврат к основной линии
        </p>
      ) : null}

      {!branch && card.status === "active" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <ActionButton onClick={() => onDone?.()}>Готово</ActionButton>
          <ActionButton muted onClick={() => onFail?.()}>
            Ошибка
          </ActionButton>
        </div>
      ) : null}
    </article>
  );
}

/**
 * Канвас плана: горизонтальный ретро-таймлайн «что агент собирается сделать и
 * что уже сделал».
 *
 * План — локальные данные (`src/lib/client/work-plan.ts`): каждый шаг
 * помечается здесь, без вызова модели. Ошибка шага раскрывает fix-ветку под
 * карточкой; успешный fix возвращает на основную линию. На сервер уходит только
 * хеш плана (`planDigest`), поэтому обновление плана не стоит токенов и не
 * меняет кэш-префикс.
 */
export function PlanCanvas({ sessionId, onClose }: PlanCanvasProps) {
  const plan = useSyncExternalStore(
    subscribeWorkPlan,
    () => getWorkPlanSnapshot(sessionId),
    getServerWorkPlanSnapshot,
  );
  // Общий план задачи: источник правды — KV, локальный кэш ускоряет открытие.
  const globalPlan = useSyncExternalStore(
    subscribeAgentPlan,
    () => getAgentPlanSnapshot(sessionId),
    getServerAgentPlanSnapshot,
  );

  useEffect(() => {
    void loadAgentPlan(sessionId);
  }, [sessionId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const progress = plan ? planProgressOf(plan) : null;
  const digest = plan ? getWorkPlanDigest(sessionId) : null;
  const timeline = plan ? buildPlanTimeline(plan) : null;
  const globalProgress = globalPlan?.progress ?? null;

  const branchesByParent = new Map<string, PlanTimelineCard[]>();
  for (const branch of timeline?.branches ?? []) {
    if (!branch.parentId) continue;
    const list = branchesByParent.get(branch.parentId) ?? [];
    list.push(branch);
    branchesByParent.set(branch.parentId, list);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-background/70 p-4 backdrop-blur-sm sm:p-8"
      role="dialog"
      aria-modal="true"
      aria-label="План работы агента"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl rounded-3xl border border-[var(--timeline-border)] bg-[var(--timeline-bg)] p-5 text-foreground shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
              plan timeline
            </p>
            <h2 className="mt-1 text-lg font-semibold tracking-tight">План работы</h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
              Статусы шагов обновляются на устройстве в реальном времени. Ошибка открывает
              fix-ветку, успешное исправление возвращает на основную линию. Хеш
              {digest ? ` ${digest}` : " не нужен"} — модель маршрут не пересказывает.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--timeline-border)] px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-[var(--timeline-card)] hover:text-foreground"
          >
            Закрыть
          </button>
        </div>


        <section className="mt-4 rounded-2xl border border-[var(--timeline-border)] bg-[var(--timeline-card)] p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-medium">Общий план задачи</h3>
            <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
              KV · {globalProgress ? `${globalProgress.done} / ${globalProgress.total}` : "—"}
            </span>
          </div>

          {globalPlan && globalProgress ? (
            <>
              <div className="mt-3 flex items-center gap-3">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-foreground transition-[width] duration-300"
                    style={{
                      width: `${Math.round((globalProgress.done / Math.max(globalProgress.total, 1)) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              <div className="mt-4 overflow-x-auto pb-2">
                <ol className="relative flex min-w-max items-start gap-4 px-1">
                  <span
                    aria-hidden="true"
                    className="absolute left-4 right-4 top-2.5 h-px bg-[var(--timeline-line)]"
                  />
                  {globalPlan.steps.map((step, index) => {
                    const isCurrent = globalPlan.currentStep?.id === step.id;
                    return (
                      <li key={step.id} className="relative z-10 flex w-56 shrink-0 flex-col">
                        <div className="flex h-5 items-center justify-center">
                          <span
                            className={cn(
                              "size-3 rounded-full border-2",
                              STATUS_DOT[step.status],
                            )}
                          />
                        </div>
                        <article
                          className={cn(
                            "mt-2 rounded-2xl border bg-[var(--timeline-card)] p-3",
                            STATUS_CARD[step.status],
                            isCurrent ? "ring-1 ring-foreground/20" : "",
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-medium leading-5">
                              {index + 1}. {step.title}
                            </p>
                            <span
                              className={cn(
                                "inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 font-mono text-[9px] uppercase",
                                STATUS_BADGE[step.status],
                              )}
                            >
                              <span aria-hidden="true">{STATUS_MARK[step.status]}</span>
                              {STATUS_LABEL[step.status]}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-3 text-xs leading-5 text-muted-foreground">
                            {step.instruction}
                          </p>
                          {step.substeps && step.substeps.length > 0 ? (
                            <ol className="mt-2 space-y-0.5 text-[11px] leading-4 text-muted-foreground">
                              {step.substeps.map((substep, substepIndex) => (
                                <li key={`${step.id}-${substepIndex}`}>
                                  {substepIndex + 1}. {substep}
                                </li>
                              ))}
                            </ol>
                          ) : null}
                          {isCurrent && step.status !== "done" ? (
                            <div className="mt-3">
                              <ActionButton
                                muted
                                onClick={() => void advanceAgentPlan(sessionId, step.id)}
                              >
                                закрыть шаг
                              </ActionButton>
                            </div>
                          ) : null}
                        </article>
                      </li>
                    );
                  })}
                </ol>
              </div>

              <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
                {globalPlan.currentStep
                  ? "Следующий запрос агента получит текущий шаг как часть задачи."
                  : "Все шаги закрыты. Новая задача начнёт новый план."}
              </p>
            </>
          ) : (
            <p className="mt-3 rounded-xl border border-dashed border-[var(--timeline-border)] p-4 text-xs leading-5 text-muted-foreground">
              Общего плана пока нет: он появится после первой задачи. Планировщик вызывается один
              раз, дальше план читается из KV.
            </p>
          )}
        </section>


        <section className="mt-4 rounded-2xl border border-[var(--timeline-border)] bg-[var(--timeline-card)] p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-medium">План текущего запроса</h3>
            <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
              {progress ? `${progress.done} / ${progress.total}` : "—"}
            </span>
          </div>

          {plan && timeline && progress ? (
            <>
              <div className="mt-3 flex items-center gap-3">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-foreground transition-[width] duration-300"
                    style={{
                      width: `${Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              <div className="mt-4 overflow-x-auto pb-2">
                <ol className="relative flex min-w-max items-start gap-4 px-1">
                  <span
                    aria-hidden="true"
                    className="absolute left-6 right-6 top-2.5 h-px bg-[var(--timeline-line)]"
                  />
                  {timeline.main.map((card) => {
                    const branches = branchesByParent.get(card.nodeId) ?? [];
                    return (
                      <li key={card.id} className="relative z-10 flex w-60 shrink-0 flex-col">
                        <div className="flex h-5 items-center justify-center">
                          <span
                            className={cn(
                              "size-3.5 rounded-full border-2",
                              STATUS_DOT[card.status],
                            )}
                          />
                        </div>

                        <TimelineCard
                          card={card}
                          onDone={() => advanceWorkPlan(sessionId, card.nodeId, true)}
                          onFail={() => advanceWorkPlan(sessionId, card.nodeId, false)}
                        />

                        {branches.length > 0 ? (
                          <div className="relative ml-5 mt-4 pl-5">
                            <span
                              aria-hidden="true"
                              className="absolute -left-5 top-0 h-7 w-5 rounded-bl-2xl border-b border-l border-[var(--timeline-line)]"
                            />
                            <span
                              aria-hidden="true"
                              className="absolute -left-5 top-7 h-[calc(100%-1.75rem)] w-px bg-[var(--timeline-line)]"
                            />
                            <div className="space-y-3">
                              {branches.map((branch) => (
                                <TimelineCard
                                  key={branch.id}
                                  card={branch}
                                  branch
                                  onFixResolved={() =>
                                    resolveWorkPlanBranch(sessionId, branch.id, true)
                                  }
                                  onFixFailed={() =>
                                    resolveWorkPlanBranch(sessionId, branch.id, false)
                                  }
                                  onRetryFix={() =>
                                    setWorkPlanNode(sessionId, branch.nodeId, "failed")
                                  }
                                />
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              </div>

              <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
                План — подсказка, а не догма: если агент пошёл иначе, отметьте шаг сами. Активный
                шаг можно закрыть или отправить в ошибку — тогда появится fix-ветка с возвратом на
                основную линию.
              </p>
            </>
          ) : (
            <p className="mt-3 rounded-xl border border-dashed border-[var(--timeline-border)] p-4 text-xs leading-5 text-muted-foreground">
              План текущего запроса появится после запуска задачи.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}