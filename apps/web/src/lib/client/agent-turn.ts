import type { AgentPlanView } from "@/lib/core/agent/global-plan";
import type { AgentPlanStepContext } from "@/lib/core/agent/reminders";
import { formatToolArgsForLog } from "@/lib/core/agent/tool-args";
import type { AgentToolEvent } from "@/lib/core/agent/tool-events";
import { patchKey } from "@/lib/core/diff/stream";
import { toPatchViews, type PatchView } from "@/lib/core/diff/view";
import type { CodePatch } from "@/lib/core/types";

/**
 * Чистые части хода агента: что уходит в `runAgent`, что показывать в пузыре и
 * как разложить патчи на диффы.
 *
 * Вынесено из `use-agent-chat`: хук держит состояние и поток, а эти правила
 * проверяются обычными тестами без React и без сети.
 */

/** Патч без пути в ответе модели применяется к точке входа — как и в runAgent. */
export const DEFAULT_PATCH_FILE = "src/App.tsx";

/** Инструменты, после которых файлы или git могли измениться вне редактора. */
export const MUTATING_TOOL_NAMES: ReadonlySet<string> = new Set([
  "create_file",
  "delete_file",
  "run_terminal_command",
  "git_init",
  "git_commit",
]);

/** Шаг общего плана в том виде, в каком его ждёт раннер (`planStep`/`planSteps`). */
export function toPlanStepContext(
  step: { id?: string; seq: number; title: string; instruction: string; type?: AgentPlanStepContext["type"]; substeps?: string[] },
  total: number,
): AgentPlanStepContext {
  return {
    ...(step.id ? { id: step.id } : {}),
    seq: step.seq,
    total,
    title: step.title,
    instruction: step.instruction,
    ...(step.type ? { type: step.type } : {}),
    ...(step.substeps && step.substeps.length > 0 ? { substeps: step.substeps } : {}),
  };
}

/** Шаги общего плана, которые ещё предстоит пройти: их автономный прогон идёт подряд. */
export function remainingPlanSteps(plan: AgentPlanView | null): AgentPlanStepContext[] {
  if (!plan) return [];
  const total = plan.steps.length;

  return plan.steps
    .filter((step) => step.status !== "done")
    .map((step) => toPlanStepContext(step, total));
}

/** Текущий шаг общего плана или null, если плана нет. */
export function currentPlanStepContext(plan: AgentPlanView | null): AgentPlanStepContext | null {
  if (!plan?.currentStep) return null;
  return toPlanStepContext(plan.currentStep, plan.steps.length);
}

/**
 * Патчи, которые ещё ждут решения человека. Уже пришедшие потоковыми событиями
 * не дублируем: ключ патча считается так же, как в стриме (`patchKey`).
 */
export function proposedPatches(
  patches: readonly CodePatch[],
  liveKeys: readonly string[],
): Array<{ view: PatchView; patch: CodePatch }> {
  const remainingLive = new Map<string, number>();
  for (const key of liveKeys) {
    remainingLive.set(key, (remainingLive.get(key) ?? 0) + 1);
  }

  const views = toPatchViews(patches, DEFAULT_PATCH_FILE);
  const proposed: Array<{ view: PatchView; patch: CodePatch }> = [];

  patches.forEach((patch, index) => {
    const key = patchKey(patch, DEFAULT_PATCH_FILE);
    const left = remainingLive.get(key) ?? 0;
    if (left > 0) {
      remainingLive.set(key, left - 1);
      return;
    }

    const view = views[index];
    if (view) proposed.push({ view, patch });
  });

  return proposed;
}

/** Что показать в пузыре агента, если модель не вернула текст ответа. */
export function finalAgentText(input: {
  text: string;
  proposedCount: number;
  incompleteStep: boolean;
}): string {
  if (input.text) return input.text;
  if (input.proposedCount > 0) return "Правки готовы — проверьте диффы ниже.";
  if (input.incompleteStep) return "Шаг не выполнен: исправьте ошибку и повторите запрос.";
  return "Задача выполнена.";
}

/** Подробности события инструмента для журнала: результат и аргументы вызова. */
export function toolEventDetail(event: AgentToolEvent): string {
  // В логе видно не только «Ошибка: не указан path», но и что именно прислала
  // модель: path/args или сырой битый JSON.
  const argsNote =
    event.kind === "tool" && (event.args || event.rawArgs)
      ? `Аргументы: ${formatToolArgsForLog(event.args, event.rawArgs)}`
      : "";

  return [event.detail, argsNote].filter(Boolean).join("\n");
}
