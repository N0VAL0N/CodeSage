"use client";

import { Fragment, useEffect, useSyncExternalStore, type ReactNode } from "react";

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

const STATUS_RAIL: Record<PlanNodeStatus, string> = {
  done: "border-success bg-success text-background",
  failed: "border-destructive bg-destructive text-background",
  active: "border-foreground bg-background text-foreground ring-2 ring-foreground/10",
  pending: "border-[var(--timeline-line)] bg-[var(--timeline-card)] text-muted-foreground",
};

const TYPE_LABEL: Record<string, string> = {
  read: "исследование",
  debug: "отладка",
  refactor: "правка",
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

interface CanvasStep {
  id: string;
  title: string;
  instruction: string;
  status: PlanNodeStatus;
  substeps?: string[];
  files?: string[];
  /** Подпись типа этапа: «исследование», «отладка», «правка» или «шаг». */
  kind?: string;
}

function ProgressBar({ done, total }: { done: number; total: number }) {
  const percent = Math.round((done / Math.max(total, 1)) * 100);
  return (
    <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
      <div
        className="h-full rounded-full bg-foreground transition-[width] duration-500"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

function StatusBadge({ status }: { status: PlanNodeStatus }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide",
        STATUS_BADGE[status],
      )}
    >
      <span aria-hidden="true">{STATUS_MARK[status]}</span>
      {STATUS_LABEL[status]}
    </span>
  );
}

/**
 * Шапка канваса: одна общая цель и прогресс к ней. Раньше цель терялась в
 * подписи «Общий план задачи», а шаги выглядели отдельными блоками без пути.
 */
function GoalBanner({
  goal,
  done,
  total,
  currentTitle,
  digest,
}: {
  goal: string;
  done: number;
  total: number;
  currentTitle?: string | null;
  digest?: string | null;
}) {
  const complete = total > 0 && done >= total;
  const percent = Math.round((done / Math.max(total, 1)) * 100);

  return (
    <section className="relative overflow-hidden rounded-3xl border border-[var(--timeline-border)] bg-[var(--timeline-card)] p-5">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full bg-foreground/[0.04] blur-2xl"
      />
      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[10px] uppercase tracking-[0.24em] text-muted-foreground">
            цель задачи
          </p>
          <h3 className="mt-2 max-w-3xl text-xl font-semibold leading-7 tracking-tight">
            {goal}
          </h3>
        </div>
        <span className="rounded-full border border-[var(--timeline-border)] px-2.5 py-1 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
          {complete ? "цель достигнута" : `${done} / ${total} этапов`}
        </span>
      </div>

      <div className="relative mt-4 flex items-center gap-3">
        <ProgressBar done={done} total={total} />
        <span className="font-mono text-xs text-muted-foreground">{percent}%</span>
      </div>

      <div className="relative mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] leading-5 text-muted-foreground">
        {currentTitle ? (
          <span>
            сейчас: <span className="text-foreground">{currentTitle}</span>
          </span>
        ) : complete ? (
          <span>все этапы закрыты — можно начинать новую задачу</span>
        ) : (
          <span>этапы ещё не начаты</span>
        )}
        {digest ? <span className="font-mono">digest {digest}</span> : null}
      </div>
    </section>
  );
}

function PathStep({
  step,
  index,
  total,
  current = false,
  branch = false,
  onDone,
  onFail,
  onFixResolved,
  onFixFailed,
  onRetryFix,
  onCloseStep,
}: {
  step: CanvasStep;
  index: number;
  total: number;
  current?: boolean;
  branch?: boolean;
  onDone?: () => void;
  onFail?: () => void;
  onFixResolved?: () => void;
  onFixFailed?: () => void;
  onRetryFix?: () => void;
  onCloseStep?: () => void;
}) {
  const label = branch ? "fix-ветка" : step.kind ?? (index === total - 1 ? "финиш" : "этап");

  return (
    <li className={cn("relative flex gap-4", branch && "ml-1")}>
      <div className="flex w-8 shrink-0 flex-col items-center">
        <span
          className={cn(
            "relative z-10 flex size-8 items-center justify-center rounded-full border-2 font-mono text-[11px] font-semibold transition-colors",
            STATUS_RAIL[step.status],
          )}
          aria-hidden="true"
        >
          {step.status === "done"
            ? "✓"
            : step.status === "failed"
              ? "✕"
              : step.status === "active"
                ? "●"
                : index + 1}
        </span>
        {index < total - 1 ? (
          <span
            aria-hidden="true"
            className={cn(
              "my-1 w-px flex-1",
              step.status === "done" ? "bg-success/60" : "bg-[var(--timeline-line)]",
            )}
          />
        ) : null}
      </div>

      <div className="min-w-0 flex-1 pb-4">
        <article
          className={cn(
            "relative rounded-2xl border p-4 transition-colors",
            branch ? "bg-[var(--timeline-branch-bg)]" : "bg-[var(--timeline-card)]",
            STATUS_CARD[step.status],
            current && "ring-1 ring-foreground/15",
          )}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                {branch ? label : `${index + 1} / ${total} · ${label}`}
              </p>
              <h3 className="mt-1 text-sm font-semibold leading-5">{step.title}</h3>
            </div>
            <StatusBadge status={step.status} />
          </div>

          <p className="mt-2 text-xs leading-5 text-muted-foreground">{step.instruction}</p>

          {step.substeps && step.substeps.length > 0 ? (
            <ol className="mt-3 space-y-1.5 border-t border-[var(--timeline-border)]/70 pt-3">
              {step.substeps.map((substep, substepIndex) => (
                <li
                  key={`${step.id}-${substepIndex}`}
                  className="flex items-start gap-2 text-[11px] leading-4 text-muted-foreground"
                >
                  <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-[var(--timeline-border)] font-mono text-[9px]">
                    {substepIndex + 1}
                  </span>
                  <span>{substep}</span>
                </li>
              ))}
            </ol>
          ) : null}

          {step.files && step.files.length > 0 ? (
            <p className="mt-3 truncate font-mono text-[10px] text-muted-foreground/80">
              файлы: {step.files.join(", ")}
            </p>
          ) : null}

          {branch && step.status === "active" ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <ActionButton onClick={() => onFixResolved?.()}>Исправлено</ActionButton>
              <ActionButton muted onClick={() => onFixFailed?.()}>
                Не помогло
              </ActionButton>
            </div>
          ) : null}

          {branch && step.status === "failed" ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <ActionButton onClick={() => onRetryFix?.()}>Повторить fix</ActionButton>
            </div>
          ) : null}

          {branch && step.status === "done" ? (
            <p className="mt-3 font-mono text-[10px] leading-4 text-muted-foreground">
              возврат к основной линии
            </p>
          ) : null}

          {!branch && step.status === "active" && onDone && onFail ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <ActionButton onClick={onDone}>Готово</ActionButton>
              <ActionButton muted onClick={onFail}>
                Ошибка
              </ActionButton>
            </div>
          ) : null}

          {!branch && step.status === "active" && onCloseStep ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <ActionButton onClick={onCloseStep}>закрыть шаг</ActionButton>
            </div>
          ) : null}
        </article>
      </div>
    </li>
  );
}

function WorkPath({
  sessionId,
  timeline,
  branchesByParent,
}: {
  sessionId: string;
  timeline: { main: PlanTimelineCard[]; branches: PlanTimelineCard[] };
  branchesByParent: Map<string, PlanTimelineCard[]>;
}) {
  return (
    <ol className="mt-4">
      {timeline.main.map((card, index) => {
        const branches = branchesByParent.get(card.nodeId) ?? [];
        return (
          <Fragment key={card.id}>
            <PathStep
              step={{
                id: card.id,
                title: card.title,
                instruction: card.instruction,
                status: card.status,
                files: card.files,
                kind: card.kind === "fix" ? "fix" : "шаг",
              }}
              index={index}
              total={timeline.main.length}
              current={card.status === "active"}
              onDone={() => advanceWorkPlan(sessionId, card.nodeId, true)}
              onFail={() => advanceWorkPlan(sessionId, card.nodeId, false)}
            />
            {branches.length > 0 ? (
              <li className="list-none pb-3 pl-12">
                <ol className="space-y-3 border-l border-dashed border-[var(--timeline-line)] pl-4">
                  {branches.map((branch, branchIndex) => (
                    <PathStep
                      key={branch.id}
                      branch
                      step={{
                        id: branch.id,
                        title: branch.title,
                        instruction: branch.instruction,
                        status: branch.status,
                        files: branch.files,
                      }}
                      index={branchIndex}
                      total={branches.length}
                      onFixResolved={() => resolveWorkPlanBranch(sessionId, branch.id, true)}
                      onFixFailed={() => resolveWorkPlanBranch(sessionId, branch.id, false)}
                      onRetryFix={() => setWorkPlanNode(sessionId, branch.nodeId, "failed")}
                    />
                  ))}
                </ol>
              </li>
            ) : null}
          </Fragment>
        );
      })}
    </ol>
  );
}

/**
 * Канвас плана: единый путь «цель → этапы → результат».
 *
 * Раньше здесь были два независимых блока (общий план из KV и локальный план
 * запроса), которые выглядели как «один блок сверху и три снизу». Теперь у
 * канваса одна шапка с общей целью и один вертикальный маршрут: этапы соединены
 * линией, активный шаг подсвечен, fix-ветки растут под упавшим шагом. План —
 * локальные данные (`work-plan.ts`) и KV (`agent-plan.ts`): обновление статусов
 * не вызывает модель и не меняет кэш-префикс.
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

  const workProgress = plan ? planProgressOf(plan) : null;
  const timeline = plan ? buildPlanTimeline(plan) : null;
  const digest = plan ? getWorkPlanDigest(sessionId) : null;
  const globalProgress = globalPlan?.progress ?? null;
  const currentGlobalId = globalPlan?.currentStep?.id ?? null;

  const branchesByParent = new Map<string, PlanTimelineCard[]>();
  for (const branch of timeline?.branches ?? []) {
    if (!branch.parentId) continue;
    const list = branchesByParent.get(branch.parentId) ?? [];
    list.push(branch);
    branchesByParent.set(branch.parentId, list);
  }

  const globalSteps: CanvasStep[] = (globalPlan?.steps ?? []).map((step) => ({
    id: step.id,
    title: step.title,
    instruction: step.instruction,
    status: step.status === "pending" && step.id === currentGlobalId ? "active" : step.status,
    substeps: step.substeps,
    kind: TYPE_LABEL[step.type] ?? "этап",
  }));
  const hasGlobalPath = globalSteps.length > 0;
  const hasWorkPath = Boolean(plan && timeline && workProgress);
  const hasAny = hasGlobalPath || hasWorkPath;

  const goal =
    globalPlan?.goal?.trim() ||
    plan?.goal?.trim() ||
    globalSteps[0]?.title ||
    "Цель задачи ещё не сформулирована";
  const done = hasGlobalPath ? (globalProgress?.done ?? 0) : (workProgress?.done ?? 0);
  const total = hasGlobalPath
    ? (globalProgress?.total ?? globalSteps.length)
    : (workProgress?.total ?? 0);
  const currentTitle = hasGlobalPath
    ? (globalPlan?.currentStep?.title ?? null)
    : (workProgress?.current?.title ?? null);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-background/70 p-4 backdrop-blur-sm sm:p-8"
      role="dialog"
      aria-modal="true"
      aria-label="План работы агента"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl rounded-3xl border border-[var(--timeline-border)] bg-[var(--timeline-bg)] p-5 text-foreground shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
              plan canvas
            </p>
            <h2 className="mt-1 text-lg font-semibold tracking-tight">Путь к цели</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--timeline-border)] px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-[var(--timeline-card)] hover:text-foreground"
          >
            Закрыть
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {hasAny ? (
            <GoalBanner
              goal={goal}
              done={done}
              total={total}
              currentTitle={currentTitle}
              digest={hasGlobalPath ? null : digest}
            />
          ) : null}

          {hasGlobalPath ? (
            <section className="rounded-3xl border border-[var(--timeline-border)] bg-[var(--timeline-card)] p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-medium">Этапы пути</h3>
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                  {globalSteps.length} этапов · KV
                </span>
              </div>
              <ol className="mt-4">
                {globalSteps.map((step, index) => {
                  const isCurrent = step.id === currentGlobalId;
                  return (
                    <PathStep
                      key={step.id}
                      step={step}
                      index={index}
                      total={globalSteps.length}
                      current={isCurrent}
                      onCloseStep={
                        isCurrent && step.status !== "done"
                          ? () => void advanceAgentPlan(sessionId, step.id)
                          : undefined
                      }
                    />
                  );
                })}
              </ol>
            </section>
          ) : null}

          {!hasGlobalPath && hasWorkPath && timeline && workProgress ? (
            <section className="rounded-3xl border border-[var(--timeline-border)] bg-[var(--timeline-card)] p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-medium">Этапы пути</h3>
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                  {workProgress.done} / {workProgress.total} · запрос
                </span>
              </div>
              <WorkPath sessionId={sessionId} timeline={timeline} branchesByParent={branchesByParent} />
            </section>
          ) : null}

          {hasGlobalPath && hasWorkPath && timeline && workProgress ? (
            <details className="group rounded-2xl border border-[var(--timeline-border)] bg-[var(--timeline-card)] p-4">
              <summary className="cursor-pointer list-none text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
                Маршрут текущего запроса · {workProgress.done} / {workProgress.total}
              </summary>
              <div className="mt-2">
                <WorkPath sessionId={sessionId} timeline={timeline} branchesByParent={branchesByParent} />
              </div>
            </details>
          ) : null}

          {!hasAny ? (
            <p className="rounded-2xl border border-dashed border-[var(--timeline-border)] bg-[var(--timeline-card)] p-5 text-xs leading-5 text-muted-foreground">
              Плана пока нет: он появится после первой задачи. Планировщик вызывается один раз,
              дальше план читается из KV и не тратит токены.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
