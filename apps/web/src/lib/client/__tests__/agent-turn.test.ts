import { describe, it, expect } from "vitest";

import type { AgentPlanView } from "@/lib/core/agent/global-plan";
import { patchKey } from "@/lib/core/diff/stream";
import type { PlanStep } from "@/lib/core/types";
import {
  DEFAULT_PATCH_FILE,
  currentPlanStepContext,
  finalAgentText,
  proposedPatches,
  remainingPlanSteps,
  toPlanStepContext,
  toolEventDetail,
} from "../agent-turn";

function step(overrides: Partial<PlanStep> = {}): PlanStep {
  return {
    id: "step-1",
    seq: 1,
    title: "Готовая форма",
    instruction: "Добавь форму заявки.",
    type: "refactor",
    status: "pending",
    result: null,
    tokensUsed: 0,
    ...overrides,
  };
}

function view(steps: PlanStep[], currentStep: PlanStep | null): AgentPlanView {
  return {
    sessionId: "session-1",
    goal: "Сделать форму",
    steps,
    currentStep,
    progress: { current: 1, total: steps.length, done: 0, xp: 0 },
    updatedAt: 1,
  };
}

describe("agent-turn", () => {
  it("передаёт шаг плана в модель вместе с микро-планом и без пустых substeps", () => {
    const withMicro = toPlanStepContext(
      step({ substeps: ["Прочитай src/App.tsx", "Создай форму"] }),
      3,
    );
    expect(withMicro).toMatchObject({
      id: "step-1",
      seq: 1,
      total: 3,
      type: "refactor",
      substeps: ["Прочитай src/App.tsx", "Создай форму"],
    });

    const withoutMicro = toPlanStepContext(step({ id: undefined, substeps: [] }), 2);
    expect(withoutMicro).not.toHaveProperty("id");
    expect(withoutMicro).not.toHaveProperty("substeps");
    expect(withoutMicro.total).toBe(2);
  });

  it("оставляет в плане только незакрытые шаги", () => {
    const done = step({ id: "done", seq: 1, status: "done" });
    const active = step({ id: "active", seq: 2, status: "active" });
    const plan = view([done, active], active);

    const remaining = remainingPlanSteps(plan);
    expect(remaining.map((item) => item.id)).toEqual(["active"]);
    expect(remaining[0].total).toBe(2);
    expect(currentPlanStepContext(plan)?.id).toBe("active");
    expect(currentPlanStepContext(null)).toBeNull();
    expect(remainingPlanSteps(null)).toEqual([]);
  });

  it("не дублирует патчи, уже пришедшие потоком", () => {
    const streamed = { search: "a", replace: "b", explanation: "", filePath: "src/App.tsx" };
    const pending = { search: "x", replace: "y", explanation: "", filePath: "src/B.tsx" };

    const proposed = proposedPatches([streamed, pending], [patchKey(streamed, DEFAULT_PATCH_FILE)]);

    expect(proposed).toHaveLength(1);
    expect(proposed[0].patch).toBe(pending);
    expect(proposed[0].view.filePath).toBe("src/B.tsx");
  });

  it("подбирает текст ответа, когда модель молчит", () => {
    expect(finalAgentText({ text: "Готово.", proposedCount: 2, incompleteStep: true })).toBe(
      "Готово.",
    );
    expect(finalAgentText({ text: "", proposedCount: 1, incompleteStep: false })).toContain(
      "Правки готовы",
    );
    expect(finalAgentText({ text: "", proposedCount: 0, incompleteStep: true })).toContain(
      "Шаг не выполнен",
    );
    expect(finalAgentText({ text: "", proposedCount: 0, incompleteStep: false })).toBe(
      "Задача выполнена.",
    );
  });

  it("склеивает результат инструмента с аргументами вызова для журнала", () => {
    expect(
      toolEventDetail({ kind: "tool", name: "read_file", detail: "Ошибка: не указан path", args: { path: "" } }),
    ).toContain("Аргументы:");
    expect(toolEventDetail({ kind: "patch", name: "src/App.tsx", detail: "применён" })).toBe(
      "применён",
    );
  });
});
