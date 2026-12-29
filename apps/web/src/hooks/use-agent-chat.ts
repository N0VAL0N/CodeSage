"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { ChatItem } from "@/components/chat/ChatMessages";
import type { PatchStatus } from "@/components/project/DiffCard";
import type { IdeEngineApi } from "@/hooks/use-ide-engine";
import type { UsageEntry } from "@/hooks/use-mentor-chat";
import {
  getAgentSettingsSnapshot,
  getServerAgentSettingsSnapshot,
  requiresToolApproval,
  subscribeAgentSettings,
} from "@/lib/client/agent-settings";
import { appendAgentTurn } from "@/lib/client/agent-report";
import {
  advanceAgentPlan,
  ensureAgentPlan,
  getAgentPlanSnapshot,
  getServerAgentPlanSnapshot,
  resetAgentPlan,
  subscribeAgentPlan,
} from "@/lib/client/agent-plan";
import { clearRemoteHistory, loadRemoteHistory } from "@/lib/client/agent-session";
import { clearChatItems, loadChatItems, saveChatItems } from "@/lib/client/chat-storage";
import { getActiveCode } from "@/lib/client/editor-state";
import { applyPatchEntry } from "@/lib/client/patch-apply";
import { readProjectRules } from "@/lib/client/project-rules";
import { refreshProjectSkeleton } from "@/lib/client/skeleton-refresh";
import {
  addUsage,
  cacheHitRate,
  emptyUsage,
  estimateCostUsd,
  normalizeUsage,
  type Usage,
} from "@/lib/client/usage";
import {
  advanceWorkPlan,
  clearWorkPlan,
  getServerWorkPlanSnapshot,
  getWorkPlanSnapshot,
  startWorkPlan,
  subscribeWorkPlan,
} from "@/lib/client/work-plan";
import { checkAssignmentRequest } from "@/lib/classes/assignment-logic";
import type { SubmissionEventEntry } from "@/lib/classes/test-results";
import type { BudgetState } from "@/lib/core/agent/budget";
import { appendHistoryTurn, type AgentMessage } from "@/lib/core/agent/history";
import { PLAN_STEP_DONE_EVENT } from "@/lib/core/agent/plan-events";
import { PLAN_NODE_IDS, planDigest, planProgressOf } from "@/lib/core/agent/planner";
import { formatToolArgsForLog } from "@/lib/core/agent/tool-args";
import {
  runAgent,
  type AgentToolCall,
  type AgentToolEvent,
  type CompletedPlanStep,
} from "@/lib/core/agent/runner";
import { buildContext } from "@/lib/core/context/builder";
import { patchKey } from "@/lib/core/diff/stream";
import { patchSummary, toPatchViews, type PatchView } from "@/lib/core/diff/view";
import {
  getProfile,
  resolveAutonomous,
  type AssignmentPolicy,
  type ContourId,
} from "@/lib/core/profiles";
import type { CodePatch, PlanStep } from "@/lib/core/types";

/** Патч без пути в ответе модели применяется к точке входа — как и в runAgent. */
const DEFAULT_PATCH_FILE = "src/App.tsx";
const USAGE_LOG_LIMIT = 12;

/** Инструменты, после которых файлы или git могли измениться вне редактора. */
const MUTATING_TOOL_NAMES: ReadonlySet<string> = new Set([
  "create_file",
  "delete_file",
  "run_terminal_command",
  "git_init",
  "git_commit",
]);

export interface AgentApprovalRequest {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface PatchEntry {
  view: PatchView;
  patch: CodePatch;
  status: PatchStatus;
  error?: string;
}

export interface UseAgentChatOptions {
  ide: IdeEngineApi;
  sessionId: string;
  skeletonText: string;
  policyMd?: string;
  contour: ContourId;
  step: PlanStep | null;
  assignment?: AssignmentPolicy;
  /** false в учебном режиме: история не читается, отправка заблокирована. */
  enabled?: boolean;
  /** Агент вызвал start_preview — воркспейс открывает панель предпросмотра. */
  onPreviewReady?: () => void;
}

/**
 * Состояние агентского чата без привязки к разметке.
 *
 * Им пользуются и полный `AgentPanel`, и минималистичный `MinimalWorkspace`:
 * переключение режима воркспейса не теряет диалог, диффы и активный стрим.
 */
export function useAgentChat({
  ide,
  sessionId,
  skeletonText,
  policyMd,
  contour,
  step,
  assignment,
  enabled = true,
  onPreviewReady,
}: UseAgentChatOptions) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [patches, setPatches] = useState<PatchEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [memoryCount, setMemoryCount] = useState(0);
  // Недельная квота: приходит с сервера, общий счётчик с наставником.
  const [budget, setBudget] = useState<BudgetState | null>(null);
  const [totals, setTotals] = useState<Usage>(emptyUsage);
  const [usageLog, setUsageLog] = useState<UsageEntry[]>([]);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  const [approvals, setApprovals] = useState<AgentApprovalRequest[]>([]);

  // Настройки автономности — внешний стор: переключатель в /settings сразу
  // меняет поведение следующего запуска без перезагрузки страницы.
  const settings = useSyncExternalStore(
    subscribeAgentSettings,
    getAgentSettingsSnapshot,
    getServerAgentSettingsSnapshot,
  );
  const autonomousActive = resolveAutonomous(
    getProfile(contour),
    settings.autonomous,
    Boolean(assignment),
  );

  // План — внешний стор: его обновляет этот хук, а читает канвас.
  const getPlanSnapshot = useCallback(() => getWorkPlanSnapshot(sessionId), [sessionId]);
  const plan = useSyncExternalStore(
    subscribeWorkPlan,
    getPlanSnapshot,
    getServerWorkPlanSnapshot,
  );
  const planProgress = plan ? planProgressOf(plan) : null;

  // Общий план задачи из KV: генерируется один раз сервером, живёт между
  // перезагрузками и не путается с планом текущего запроса.
  const getGlobalPlanSnapshot = useCallback(() => getAgentPlanSnapshot(sessionId), [sessionId]);
  const globalPlan = useSyncExternalStore(
    subscribeAgentPlan,
    getGlobalPlanSnapshot,
    getServerAgentPlanSnapshot,
  );

  const seqRef = useRef(0);
  const eventSeqRef = useRef(0);
  const requestSeqRef = useRef(0);
  const approvalSeqRef = useRef(0);
  const patchSeqRef = useRef(0);
  /** Разрешения ожидающих подтверждений: id → resolve(boolean). */
  const approvalResolversRef = useRef(new Map<string, (allow: boolean) => void>());
  /** Ключи патчей, уже пришедших потоковыми событиями в этом ходе. */
  const livePatchKeysRef = useRef<string[]>([]);
  // «Стоп» обрывает fetch и поток модели; «Повторить» повторяет последний запрос.
  const abortRef = useRef<AbortController | null>(null);
  // Шаги текущего хода: уходят в отчёт преподавателю вместе с запросом и ответом.
  const turnEventsRef = useRef<SubmissionEventEntry[]>([]);
  // Короткая память диалога: сервер держит её в KV, клиент отправляет вместе с запросом.
  const historyRef = useRef<AgentMessage[]>([]);
  /**
   * Скелет, зафиксированный перед первым запросом сессии. Обновляем его
   * принудительно из песочницы один раз, а дальше не трогаем: cachePrefix
   * должен оставаться байт-в-байт, иначе кэш промпта сбрасывается на каждом ходу.
   */
  const activeSkeletonRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    // После перезагрузки вкладки диалог продолжается: история приходит из KV,
    // а локальный снимок (с событиями инструментов) поднимается сразу.
    void (async () => {
      const remotePromise = loadRemoteHistory(sessionId);
      await Promise.resolve();
      if (cancelled) return;

      const local = loadChatItems<ChatItem>(sessionId, "agent");
      if (local.length > 0) {
        setItems((previous) => (previous.length > 0 ? previous : local));
      }

      const remote = await remotePromise;
      if (cancelled) return;
      if (remote.messages.length === 0) {
        // Новая сессия, но у аккаунта есть итерационная память: показываем её
        // размер в шапке, чтобы было видно, что агент помнит прошлые задачи.
        if (remote.accountMemory.length > 0) setMemoryCount(remote.accountMemory.length);
        return;
      }

      historyRef.current = remote.messages;
      setMemoryCount(remote.messages.length + remote.accountMemory.length);

      const restored: ChatItem[] = [];
      remote.messages.forEach((message, index) => {
        if (message.role !== "user" && message.role !== "assistant") return;
        const text = typeof message.content === "string" ? message.content.trim() : "";
        if (text.length === 0) return;

        restored.push({
          id: `remote-${index}`,
          role: message.role === "user" ? "user" : "assistant",
          author: message.role === "user" ? "ты" : "агент",
          text,
          status: "done",
        });
      });

      if (restored.length > 0) setItems((previous) => (previous.length > 0 ? previous : restored));
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, sessionId]);

  // Каждое изменение диалога сохраняем локально; пустой чат чистится в reset().
  useEffect(() => {
    if (!enabled || items.length === 0) return;
    saveChatItems(sessionId, "agent", items);
  }, [enabled, items, sessionId]);

  const appendToAgent = useCallback((agentId: string, patch: (item: ChatItem) => ChatItem) => {
    setItems((previous) => previous.map((item) => (item.id === agentId ? patch(item) : item)));
  }, []);

  const resolveApproval = useCallback((id: string, allow: boolean) => {
    const resolver = approvalResolversRef.current.get(id);
    if (!resolver) return;

    approvalResolversRef.current.delete(id);
    setApprovals((previous) => previous.filter((item) => item.id !== id));
    resolver(allow);
  }, []);

  const requestApproval = useCallback((call: AgentToolCall): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      const id = `approval-${(approvalSeqRef.current += 1)}`;
      approvalResolversRef.current.set(id, resolve);
      setApprovals((previous) => [...previous, { id, name: call.name, args: call.args }]);
    });
  }, []);

  /** Отклоняет все ожидающие подтверждения: «Стоп» не должен оставлять их висеть. */
  const clearApprovals = useCallback(() => {
    if (approvalResolversRef.current.size === 0) return;

    const pending = [...approvalResolversRef.current.values()];
    approvalResolversRef.current.clear();
    setApprovals([]);
    for (const resolve of pending) resolve(false);
  }, []);

  /**
   * Автономный прогон закрывает в KV все шаги, которые успел пройти. Идём
   * последовательно: KV-обновление читает и пишет документ целиком.
   */
  const advanceCompletedSteps = useCallback(
    async (steps: CompletedPlanStep[] | undefined): Promise<boolean> => {
      if (!steps || steps.length === 0) return false;
      for (const step of steps) {
        await advanceAgentPlan(sessionId, step.id, step.result);
      }
      return true;
    },
    [sessionId],
  );

  const resolveSkeleton = useCallback(
    async (signal?: AbortSignal): Promise<string> => {
      if (activeSkeletonRef.current) return activeSkeletonRef.current;

      let fresh: string | null = null;
      try {
        fresh = await refreshProjectSkeleton({
          sessionId,
          files: ide.files,
          readFile: ide.readFile,
          policyMd,
          signal,
        });
      } catch (error: unknown) {
        // «Стоп» во время обновления скелета — штатная отмена запроса.
        if (signal?.aborted) throw error;
      }

      const resolved = fresh ?? skeletonText;
      activeSkeletonRef.current = resolved;
      return resolved;
    },
    [ide.files, ide.readFile, policyMd, sessionId, skeletonText],
  );

  const submit = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!enabled || !text || isRunning) return;

      // Новый ход — новый набор шагов: иначе отчёт склеит чужие инструменты.
      turnEventsRef.current = [];
      livePatchKeysRef.current = [];

      // В режиме задания оффтоп и инъекции отбиваем до платного запроса.
      // Сервер делает ту же проверку — клиентская нужна для мгновенного ответа.
      if (assignment) {
        const verdict = checkAssignmentRequest(text, {
          title: assignment.title,
          description: assignment.description,
        });

        if (!verdict.ok) {
          const reason = verdict.reason ?? "Запрос отклонён.";
          setError(reason);
          setDraft("");
          setItems((previous) => [
            ...previous,
            { id: `user-${seqRef.current + 1}`, role: "user", author: "ты", text, status: "done" },
            {
              id: `agent-${seqRef.current + 2}`,
              role: "assistant",
              author: "агент",
              text: reason,
              status: "done",
              events: [],
            },
          ]);
          seqRef.current += 2;
          // Отказ — тоже часть работы студента: преподаватель должен видеть попытку.
          appendAgentTurn(sessionId, {
            request: text,
            response: reason,
            events: [{ name: "assignment-filter", detail: verdict.code ?? "rejected" }],
            rejected: true,
          });
          return;
        }
      }

      setDraft("");
      setError(null);
      setLastPrompt(text);

      const agentId = `agent-${seqRef.current + 1}`;
      const userId = `user-${seqRef.current + 2}`;
      seqRef.current += 2;

      setItems((previous) => [
        ...previous,
        { id: userId, role: "user", author: "ты", text, status: "done" },
        { id: agentId, role: "assistant", author: "агент", text: "", status: "streaming", events: [] },
      ]);
      setIsRunning(true);

      // План строится локально: это данные, а не запрос к модели.
      const active = getActiveCode();
      const planFiles = [active?.path, ...ide.files]
        .filter((path): path is string => typeof path === "string" && path.length > 0)
        .slice(0, 5);
      const workPlan = startWorkPlan(sessionId, text, planFiles);

      const requestIndex = requestSeqRef.current + 1;
      requestSeqRef.current = requestIndex;

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        // Принудительное обновление скелета перед стартом/планированием: модель
        // видит актуальные файлы песочницы, а не снимок момента импорта.
        const activeSkeleton = await resolveSkeleton(controller.signal);

        // Общий план: сервер вернёт уже сохранённый в KV или один раз сгенерирует
        // новый. Ошибка планировщика не блокирует задачу — работаем с локальным.
        const taskPlan = (await ensureAgentPlan(
          {
            sessionId,
            task: text,
            project: policyMd
              ? { skeletonText: activeSkeleton, policyMd }
              : { skeletonText: activeSkeleton },
            ...(assignment ? { assignmentId: assignment.id } : {}),
          },
          controller.signal,
        )) ?? globalPlan;
        const currentPlanStep = taskPlan?.currentStep ?? null;
        const remainingPlanSteps = taskPlan
          ? taskPlan.steps
              .filter((item) => item.status !== "done")
              .map((item) => ({
                id: item.id,
                seq: item.seq,
                total: taskPlan.steps.length,
                title: item.title,
                instruction: item.instruction,
                type: item.type,
                ...(item.substeps && item.substeps.length > 0 ? { substeps: item.substeps } : {}),
              }))
          : [];

        // «Стоп» во время генерации плана: платный прогон агента уже не нужен.
        if (controller.signal.aborted) {
          appendToAgent(agentId, (item) => ({
            ...item,
            text: [item.text.trim(), "Остановлено."].filter(Boolean).join("\n\n"),
            status: "done",
          }));
          return;
        }

        // Авточекпоинт до работы агента: даже create_file и терминал не теряются.
        const pre = await ide.autoCheckpoint(`Перед агентом: ${text.slice(0, 60)}`);
        if (pre.exitCode !== 0) setError(pre.output);

        const engine = await ide.getEngine();
        let projectGraph = "";
        try {
          projectGraph = await engine.dependencyGraph();
        } catch {
          // Граф — подсказка первому контексту; без него агент работает как раньше.
        }

        // Правила проекта (AGENTS.md/HARDCODE.md/.codesage/rules.md) читаем из
        // песочницы: сервер положит их в динамическую часть контекста, поэтому
        // агент знает конвенции репозитория с первого раунда.
        const projectRules = await readProjectRules(ide.files, ide.readFile);

        // Тот же конверт, что у наставника: префикс кэша из скелета и политики,
        // активный файл — в динамической части.
        const payload = buildContext({
          skeleton: { modules: [], totalFiles: 0, totalFunctions: 0 },
          skeletonText: activeSkeleton,
          policyMd,
          currentStep: step,
          dynamicCode: active ? `${active.path}\n\n${active.content}` : undefined,
        });

        const result = await runAgent({
          engine,
          payload,
          projectRules,
          userMessage: text,
          onChunk: (chunk) => appendToAgent(agentId, (item) => ({ ...item, text: item.text + chunk })),
          onThinking: (chunk) =>
            appendToAgent(agentId, (item) => ({
              ...item,
              thinking: (item.thinking ?? "") + chunk,
            })),
          onPatch: (event) => {
            if (!event.applied) return;

            livePatchKeysRef.current.push(patchKey(event.patch, DEFAULT_PATCH_FILE));
            const [baseView] = toPatchViews([event.patch], DEFAULT_PATCH_FILE);
            if (!baseView) return;

            const view: PatchView = {
              ...baseView,
              id: `${baseView.filePath}#${(patchSeqRef.current += 1)}`,
            };
            setPatches((previous) => [
              ...previous,
              {
                view,
                patch: event.patch,
                status: event.ok ? "applied" : "failed",
                ...(event.error ? { error: event.error } : {}),
              },
            ]);

            // Патч уже записан в VFS движком: редактор и дерево файлов
            // перечитывают состояние сразу, как в Cline/Cursor.
            void ide.syncEngine();
            if (event.ok) advanceWorkPlan(sessionId, PLAN_NODE_IDS.fix, true);
          },
          onTool: (event: AgentToolEvent) => {
            // В логе видно не только «Ошибка: не указан path», но и что именно
            // прислала модель: path/args или сырой битый JSON.
            const argsNote =
              event.kind === "tool" && (event.args || event.rawArgs)
                ? `Аргументы: ${formatToolArgsForLog(event.args, event.rawArgs)}`
                : "";
            const detail = [event.detail, argsNote].filter(Boolean).join("\n");

            turnEventsRef.current.push({
              name: event.kind === "tool" ? event.name : `patch:${event.name}`,
              detail,
            });

            if (
              event.kind === "tool" &&
              event.name === "start_preview" &&
              !event.detail.startsWith("Ошибка")
            ) {
              onPreviewReady?.();
            }

            if (event.kind === "tool" && MUTATING_TOOL_NAMES.has(event.name)) {
              void ide.syncEngine();
            }

            appendToAgent(agentId, (item) => {
              // Текст раунда, после которого модель позвала инструмент, —
              // промежуточное рассуждение, а не итоговый ответ. Уведомление о
              // патче приходит уже после финального текста, его не переносим.
              const intermediate = event.kind === "tool" ? item.text.trim() : "";
              const thinking = [item.thinking?.trim(), intermediate].filter(Boolean).join("\n\n");

              return {
                ...item,
                text: event.kind === "tool" ? "" : item.text,
                ...(thinking ? { thinking } : {}),
                events: [
                  ...(item.events ?? []),
                  {
                    id: `event-${(eventSeqRef.current += 1)}`,
                    label: event.kind === "tool" ? `[${event.name}]` : `патч ${event.name}`,
                    detail,
                    name: event.name,
                  },
                ],
              };
            });

            // План обновляется сразу по событию, без вызова модели: патч — это
            // конец исследования, предпросмотр/коммит — конец исправления.
            if (event.kind === "patch") {
              advanceWorkPlan(sessionId, PLAN_NODE_IDS.research, true);
            } else if (event.name === "start_preview" || event.name === "git_commit") {
              advanceWorkPlan(sessionId, PLAN_NODE_IDS.fix, true);
            }

            // Общий план из KV: автономный прогон закрывает шаг сразу, поэтому
            // канвас показывает выполненный этап, не дожидаясь конца прогона.
            if (event.kind === "tool" && event.name === PLAN_STEP_DONE_EVENT) {
              const stepId = typeof event.args?.stepId === "string" ? event.args.stepId : null;
              if (stepId) void advanceAgentPlan(sessionId, stepId, null);
            }
          },
          history: historyRef.current,
          // Хеш плана — метаданные: план на сервере не пересказывается, кэш цел.
          planHash: planDigest(workPlan),
          ...(currentPlanStep && taskPlan
            ? {
                planStep: {
                  id: currentPlanStep.id,
                  seq: currentPlanStep.seq,
                  total: taskPlan.steps.length,
                  title: currentPlanStep.title,
                  instruction: currentPlanStep.instruction,
                  type: currentPlanStep.type,
                  ...(currentPlanStep.substeps && currentPlanStep.substeps.length > 0
                    ? { substeps: currentPlanStep.substeps }
                    : {}),
                },
              }
            : {}),
          ...(remainingPlanSteps.length > 0 ? { planSteps: remainingPlanSteps } : {}),
          autonomous: settings.autonomous,
          approveTool: (call) => {
            // Автономный режим не спрашивает подтверждений — иначе скрытый
            // список подтверждений остановил бы прогон.
            if (autonomousActive || !requiresToolApproval(call.name, settings)) return true;
            return requestApproval(call);
          },
          contour,
          sessionId,
          patchMode: settings.autoApproveEdits || autonomousActive ? "apply" : "propose",
          projectGraph,
          signal: controller.signal,
          ...(assignment ? { assignment } : {}),
        });

        if (result.stopped) {
          await advanceCompletedSteps(result.completedPlanSteps);
          appendToAgent(agentId, (item) => ({
            ...item,
            text: [item.text.trim(), "Остановлено."].filter(Boolean).join("\n\n"),
            status: "done",
          }));
          appendAgentTurn(sessionId, {
            request: text,
            response: result.text || "Остановлено пользователем",
            events: [...turnEventsRef.current],
            usage: result.usage ?? null,
          });
          return;
        }

        // Ход диалога — в короткую память: следующий запрос увидит предыдущие.
        // В историю идёт весь `produced` прогона (вызовы инструментов и их
        // результаты), иначе агент не помнит файлы, которые сам же и записал.
        historyRef.current = appendHistoryTurn(historyRef.current, text, result.produced, {
          text: result.text,
          ...(result.reasoning ? { reasoning: result.reasoning } : {}),
        });
        setMemoryCount(historyRef.current.length);
        // Остаток квоты — из последнего ответа сервера (может отсутствовать без KV).
        if (result.budget) setBudget(result.budget);

        if (result.usage) {
          const usage = normalizeUsage(result.usage);
          const entry: UsageEntry = {
            ...usage,
            index: requestIndex,
            hitRate: cacheHitRate(usage),
            costUsd: estimateCostUsd(usage),
          };
          setTotals((previous) => addUsage(previous, usage));
          setUsageLog((previous) => [...previous, entry].slice(-USAGE_LOG_LIMIT));
        }

        // Патчи, уже пришедшие потоковыми событиями, не дублируем: в очередь
        // попадают только те, что ждут решения человека (режим propose).
        const remainingLive = new Map<string, number>();
        for (const key of livePatchKeysRef.current) {
          remainingLive.set(key, (remainingLive.get(key) ?? 0) + 1);
        }

        const views = toPatchViews(result.patches, DEFAULT_PATCH_FILE);
        const proposed: PatchEntry[] = [];
        result.patches.forEach((patch, index) => {
          const key = patchKey(patch, DEFAULT_PATCH_FILE);
          const left = remainingLive.get(key) ?? 0;
          if (left > 0) {
            remainingLive.set(key, left - 1);
            return;
          }

          const view = views[index];
          if (view) {
            proposed.push({
              view: { ...view, id: `${view.filePath}#${(patchSeqRef.current += 1)}` },
              patch,
              status: "pending",
            });
          }
        });

        if (proposed.length > 0) {
          setPatches((previous) => [...previous, ...proposed]);
          void ide.refreshGit();
        } else if (livePatchKeysRef.current.length > 0) {
          ide.persist("правки агента");
          void ide.refreshGit();
        }

        // План: исследование закрыто, дальше исправление. Если правок нет,
        // исправление тоже закрыто — агент ответил текстом. Неполный шаг
        // (ошибка инструмента/заглушка/план без действия) не двигает план.
        if (!result.incompleteStep) {
          advanceWorkPlan(sessionId, PLAN_NODE_IDS.research, true);
          if (proposed.length === 0) {
            advanceWorkPlan(sessionId, PLAN_NODE_IDS.fix, true);
          }
        }

        // Общий план из KV двигается тем же событием, но только по серверу:
        // клиент не может «нарисовать» прогресс, которого нет в хранилище.
        // Автономный прогон сам сообщает, какие шаги успел пройти.
        const advanced = await advanceCompletedSteps(result.completedPlanSteps);
        if (!advanced && currentPlanStep && !result.incompleteStep) {
          void advanceAgentPlan(
            sessionId,
            currentPlanStep.id,
            result.text ? result.text.slice(0, 500) : null,
          );
        }

        const finalText =
          result.text ||
          (proposed.length > 0
            ? "Правки готовы — проверьте диффы ниже."
            : result.incompleteStep
              ? "Шаг не выполнен: исправьте ошибку и повторите запрос."
              : "Задача выполнена.");

        // result.text уже очищен от патч-блоков: итоговый ответ не смешивается
        // со служебными SEARCH/REPLACE-фрагментами.
        appendToAgent(agentId, (item) => ({
          ...item,
          text: finalText,
          status: result.incompleteStep ? "error" : "done",
          ...(result.suggestions && result.suggestions.length > 0
            ? { suggestions: result.suggestions }
            : {}),
        }));

        // Отчёт преподавателю: запрос, ответ и шаги этого хода.
        appendAgentTurn(sessionId, {
          request: text,
          response: finalText,
          events: [...turnEventsRef.current],
          usage: result.usage ?? null,
        });
      } catch (cause) {
        const aborted = controller.signal.aborted;
        const detail = aborted
          ? "Поток остановлен."
          : cause instanceof Error
            ? cause.message
            : String(cause);

        if (aborted) {
          appendToAgent(agentId, (item) => ({
            ...item,
            text: [item.text.trim(), "Остановлено."].filter(Boolean).join("\n\n"),
            status: "done",
          }));
        } else {
          setError(detail);
          appendToAgent(agentId, (item) => ({ ...item, text: detail, status: "error" }));
        }

        appendAgentTurn(sessionId, {
          request: text,
          response: aborted ? "Остановлено пользователем" : `Ошибка: ${detail}`,
          events: [...turnEventsRef.current],
        });
      } finally {
        abortRef.current = null;
        clearApprovals();
        setIsRunning(false);
      }
    },
    [
      advanceCompletedSteps,
      appendToAgent,
      assignment,
      autonomousActive,
      clearApprovals,
      contour,
      enabled,
      globalPlan,
      ide,
      isRunning,
      onPreviewReady,
      policyMd,
      requestApproval,
      resolveSkeleton,
      sessionId,
      settings,
      step,
    ],
  );

  const apply = useCallback(
    async (view: PatchView) => {
      const entry = patches.find((item) => item.view.id === view.id);
      if (!entry || entry.status !== "pending") return;

      // Чекпоинт фиксирует состояние ДО правки: именно к нему ведёт «откатить».
      await ide.autoCheckpoint(`Перед правкой: ${entry.view.filePath}`);
      const outcome = await applyPatchEntry(ide, entry.view.filePath, entry.patch);
      setPatches((previous) =>
        previous.map((item) =>
          item.view.id === view.id
            ? { ...item, status: outcome.ok ? "applied" : "failed", error: outcome.error }
            : item,
        ),
      );

      if (outcome.ok) {
        ide.persist("правки агента");
        void ide.refreshGit();
        // Патч применён — исправление закрыто, дальше проверка.
        advanceWorkPlan(sessionId, PLAN_NODE_IDS.fix, true);
      }
    },
    [ide, patches, sessionId],
  );

  const applyAll = useCallback(async () => {
    const pending = patches.filter((item) => item.status === "pending");
    if (pending.length === 0) return;

    await ide.autoCheckpoint("Перед правками агента");
    for (const entry of pending) {
      const outcome = await applyPatchEntry(ide, entry.view.filePath, entry.patch);
      setPatches((previous) =>
        previous.map((item) =>
          item.view.id === entry.view.id
            ? { ...item, status: outcome.ok ? "applied" : "failed", error: outcome.error }
            : item,
        ),
      );
    }

    if (pending.length > 0) {
      ide.persist("правки агента");
      void ide.refreshGit();
      advanceWorkPlan(sessionId, PLAN_NODE_IDS.fix, true);
    }
  }, [ide, patches, sessionId]);

  const reject = useCallback((view: PatchView) => {
    setPatches((previous) =>
      previous.map((item) =>
        item.view.id === view.id ? { ...item, status: "rejected" } : item,
      ),
    );
  }, []);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    clearApprovals();
  }, [clearApprovals]);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    clearApprovals();
    setItems([]);
    setPatches([]);
    setError(null);
    historyRef.current = [];
    activeSkeletonRef.current = null;
    setMemoryCount(0);
    setLastPrompt(null);
    livePatchKeysRef.current = [];
    // «Новая задача» — чистая память и чистый план: старое облако этой сессии
    // больше не нужно, канвас не должен показывать прошлый маршрут.
    clearWorkPlan(sessionId);
    clearChatItems(sessionId, "agent");
    void resetAgentPlan(sessionId);
    void clearRemoteHistory(sessionId);
  }, [clearApprovals, sessionId]);

  const activePlanProgress = globalPlan?.progress ?? planProgress;
  const planLabel = activePlanProgress
    ? `План ${activePlanProgress.done}/${activePlanProgress.total}`
    : "План";

  return {
    items,
    patches,
    draft,
    setDraft,
    isRunning,
    error,
    memoryCount,
    budget,
    totals,
    usageLog,
    lastPrompt,
    planProgress,
    planLabel,
    settings,
    approvals,
    resolveApproval,
    summary: patchSummary(patches.map((item) => item.view)),
    pendingCount: patches.filter((item) => item.status === "pending").length,
    submit,
    apply,
    applyAll,
    reject,
    stop,
    reset,
  };
}

export type AgentChatApi = ReturnType<typeof useAgentChat>;




