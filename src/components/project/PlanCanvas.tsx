"use client";

import { useEffect, useSyncExternalStore } from "react";

import {
  advanceAgentPlan,
  getAgentPlanSnapshot,
  getServerAgentPlanSnapshot,
  loadAgentPlan,
  subscribeAgentPlan,
} from "@/lib/client/agent-plan";
import {
  getServerWorkPlanSnapshot,
  getWorkPlanDigest,
  getWorkPlanSnapshot,
  setWorkPlanNode,
  subscribeWorkPlan,
} from "@/lib/client/work-plan";
import { planProgressOf, type PlanNode, type PlanNodeStatus } from "@/lib/core/agent/planner";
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

function statusClass(status: PlanNodeStatus): string {
  if (status === "done") return "border-success/50 text-success";
  if (status === "failed") return "border-destructive/50 text-destructive";
  if (status === "active") return "border-foreground/40";
  return "border-border/60 text-muted-foreground";
}

/**
 * Канвас плана: что агент собирается сделать и что уже сделал.
 *
 * План — локальные данные (`src/lib/client/work-plan.ts`): каждый шаг
 * помечается здесь, без вызова модели. На сервер уходит только хеш плана
 * (`planDigest`), поэтому обновление плана не стоит токенов и не меняет
 * кэш-префикс.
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
  const nodes: PlanNode[] = plan ? Object.values(plan.nodes) : [];
  const globalProgress = globalPlan?.progress ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-background/70 p-4 backdrop-blur-sm sm:p-8"
      role="dialog"
      aria-modal="true"
      aria-label="План работы агента"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-border/60 bg-background p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">План работы</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Общий план задачи хранится в KV и генерируется один раз; шаги закрываются на
              сервере. План текущего запроса обновляется на устройстве. Хеш
              {digest ? ` ${digest}` : " не нужен"} — модель маршрут не пересказывает.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border/60 px-2 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            Закрыть
          </button>
        </div>


        {globalPlan && globalProgress ? (
          <section className="mt-4 rounded-xl border border-border/60 p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-medium">Общий план задачи</h3>
              <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                KV · {globalProgress.done} / {globalProgress.total}
              </span>
            </div>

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

            <ol className="mt-4 flex flex-col gap-2">
              {globalPlan.steps.map((step, index) => {
                const isCurrent = globalPlan.currentStep?.id === step.id;

                return (
                  <li
                    key={step.id}
                    className={cn(
                      "rounded-xl border p-3",
                      statusClass(step.status),
                      isCurrent ? "ring-1 ring-foreground/20" : "",
                    )}
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <span aria-hidden className="font-mono text-xs">
                          {STATUS_MARK[step.status]}
                        </span>
                        {index + 1}. {step.title}
                      </p>
                      <span className="font-mono text-[10px] uppercase tracking-wide">
                        {STATUS_LABEL[step.status]}
                      </span>
                    </div>

                    <p className="mt-1 text-xs leading-5 text-muted-foreground">{step.instruction}</p>

                    {isCurrent && step.status !== "done" ? (
                      <button
                        type="button"
                        onClick={() => void advanceAgentPlan(sessionId, step.id)}
                        className="mt-2 text-[11px] text-muted-foreground underline underline-offset-4 hover:text-foreground"
                      >
                        закрыть шаг
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ol>

            <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
              {globalPlan.currentStep
                ? "Следующий запрос агента получит текущий шаг как часть задачи."
                : "Все шаги закрыты. Новая задача начнёт новый план."}
            </p>
          </section>
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-border/60 p-4 text-xs leading-5 text-muted-foreground">
            Общего плана пока нет: он появится после первой задачи. Планировщик вызывается один
            раз, дальше план читается из KV.
          </div>
        )}

        {plan && progress ? (
          <section className="mt-4 rounded-xl border border-border/60 p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-medium">План текущего запроса</h3>
              <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                {progress.done} / {progress.total}
              </span>
            </div>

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

            <ol className="mt-4 flex flex-col gap-2">
              {nodes.map((node, index) => (
                <li key={node.id} className={cn("rounded-xl border p-3", statusClass(node.status))}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                      <span aria-hidden className="font-mono text-xs">
                        {STATUS_MARK[node.status]}
                      </span>
                      {index + 1}. {node.title}
                    </p>
                    <span className="font-mono text-[10px] uppercase tracking-wide">
                      {STATUS_LABEL[node.status]}
                    </span>
                  </div>

                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{node.instruction}</p>

                  {node.files.length > 0 ? (
                    <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground/80">
                      файлы: {node.files.join(", ")}
                    </p>
                  ) : null}

                  {node.status === "active" || node.status === "pending" ? (
                    <button
                      type="button"
                      onClick={() => setWorkPlanNode(sessionId, node.id, "done")}
                      className="mt-2 text-[11px] text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    >
                      отметить выполненным
                    </button>
                  ) : null}
                </li>
              ))}
            </ol>

            <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
              План — подсказка, а не догма: если агент пошёл иначе, отметьте шаг сами. Правки
              применяются только после подтверждения.
            </p>
          </section>
        ) : null}
      </div>
    </div>
  );
}
