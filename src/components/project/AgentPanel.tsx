"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { ChatComposer } from "@/components/chat/ChatComposer";
import { ChatMessages, type ChatItem } from "@/components/chat/ChatMessages";
import { BudgetMeter } from "@/components/project/BudgetMeter";
import { DiffCard, type PatchStatus } from "@/components/project/DiffCard";
import { UsageMeter } from "@/components/project/UsageMeter";
import type { IdeEngineApi } from "@/hooks/use-ide-engine";
import type { UsageEntry } from "@/hooks/use-mentor-chat";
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
import { getActiveCode } from "@/lib/client/editor-state";
import { applyPatchEntry } from "@/lib/client/patch-apply";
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
import type { BudgetState } from "@/lib/core/agent/budget";
import type { AgentMessage } from "@/lib/core/agent/history";
import { PLAN_NODE_IDS, planDigest, planProgressOf } from "@/lib/core/agent/planner";
import { runAgent, type AgentToolEvent } from "@/lib/core/agent/runner";
import { buildContext } from "@/lib/core/context/builder";
import { checkAssignmentRequest } from "@/lib/classes/assignment-logic";
import type { SubmissionEventEntry } from "@/lib/classes/test-results";
import { patchSummary, toPatchViews, type PatchView } from "@/lib/core/diff/view";
import { getProfile, type AssignmentPolicy, type ContourId } from "@/lib/core/profiles";
import type { CodePatch, PlanStep } from "@/lib/core/types";


/** Патч без пути в ответе модели применяется к точке входа — как и в runAgent. */
const DEFAULT_PATCH_FILE = "src/App.tsx";

const QUICK_TASKS = [
  "Что в этом проекте стоит улучшить в первую очередь? Предложи правку.",
  "Найди обработку ошибок и предложи минимальный патч.",
  "Обнови README: коротко опиши проект и как его запустить.",
] as const;

const USAGE_LOG_LIMIT = 12;

interface AgentPanelProps {
  ide: IdeEngineApi;
  sessionId: string;
  skeletonText: string;
  policyMd?: string;
  contour: ContourId;
  step: PlanStep | null;
  /** Открыть канвас плана: состояние плана живёт здесь, показ — в ProjectSessionView. */
  onOpenPlan: () => void;
  /** Режим задания класса: границы файлов и запрет оффтопа. */
  assignment?: AssignmentPolicy;
}

interface PatchEntry {
  view: PatchView;
  patch: CodePatch;
  status: PatchStatus;
  error?: string;
}

/**
 * Агент с инструментами (файлы, терминал, git) поверх той же песочницы, что и
 * наставник.
 *
 * Интерфейс общий с наставником (`ChatMessages` + `ChatComposer`), но у агента
 * есть шаги: вызовы инструментов и патчи приходят событиями и рисуются под
 * ответом. План работы обновляется на устройстве после каждого шага, а на
 * сервер уходит только его хеш — модель не тратит токены на пересказ плана.
 */
export function AgentPanel({
  ide,
  sessionId,
  skeletonText,
  policyMd,
  contour,
  step,
  onOpenPlan,
  assignment,
}: AgentPanelProps) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [patches, setPatches] = useState<PatchEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [memoryCount, setMemoryCount] = useState(0);
  // Дневная квота: приходит с сервера, общий счётчик с наставником.
  const [budget, setBudget] = useState<BudgetState | null>(null);
  const [totals, setTotals] = useState<Usage>(emptyUsage);
  const [usageLog, setUsageLog] = useState<UsageEntry[]>([]);

  // План — внешний стор: его обновляет этот компонент, а читает канвас.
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
  // «Стоп» обрывает fetch и поток модели; «Повторить» повторяет последний запрос.
  const abortRef = useRef<AbortController | null>(null);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  // Шаги текущего хода: уходят в отчёт преподавателю вместе с запросом и ответом.
  const turnEventsRef = useRef<SubmissionEventEntry[]>([]);
  // Короткая память диалога: сервер держит её в KV, клиент отправляет вместе с запросом.
  const historyRef = useRef<AgentMessage[]>([]);
  const profile = getProfile(contour);

  useEffect(() => {
    let cancelled = false;

    // После перезагрузки вкладки диалог продолжается: история приходит из KV.
    void (async () => {
      const remote = await loadRemoteHistory(sessionId);
      if (cancelled || remote.messages.length === 0) return;

      historyRef.current = remote.messages;
      setMemoryCount(remote.messages.length);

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
  }, [sessionId]);

  // План из KV загружает ProjectSessionView: канвас и кнопка читают один стор.

  const appendToAgent = useCallback((agentId: string, patch: (item: ChatItem) => ChatItem) => {
    setItems((previous) => previous.map((item) => (item.id === agentId ? patch(item) : item)));
  }, []);

  const submit = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || isRunning) return;

      // Новый ход — новый набор шагов: иначе отчёт склеит чужие инструменты.
      turnEventsRef.current = [];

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
        // Общий план: сервер вернёт уже сохранённый в KV или один раз сгенерирует
        // новый. Ошибка планировщика не блокирует задачу — работаем с локальным.
        const taskPlan = (await ensureAgentPlan(
          {
            sessionId,
            task: text,
            project: policyMd ? { skeletonText, policyMd } : { skeletonText },
            ...(assignment ? { assignmentId: assignment.id } : {}),
          },
          controller.signal,
        )) ?? globalPlan;
        const currentPlanStep = taskPlan?.currentStep ?? null;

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

        // Тот же конверт, что у наставника: префикс кэша из скелета и политики,
        // активный файл — в динамической части.
        const payload = buildContext({
          skeleton: { modules: [], totalFiles: 0, totalFunctions: 0 },
          skeletonText,
          policyMd,
          currentStep: step,
          dynamicCode: active ? `${active.path}\n\n${active.content}` : undefined,
        });

        const result = await runAgent({
          engine,
          payload,
          userMessage: text,
          onChunk: (chunk) => appendToAgent(agentId, (item) => ({ ...item, text: item.text + chunk })),
          onTool: (event: AgentToolEvent) => {
            turnEventsRef.current.push({
              name: event.kind === "tool" ? event.name : `patch:${event.name}`,
              detail: event.detail,
            });

            appendToAgent(agentId, (item) => ({
              ...item,
              events: [
                ...(item.events ?? []),
                {
                  id: `event-${(eventSeqRef.current += 1)}`,
                  label: event.kind === "tool" ? `[${event.name}]` : `патч ${event.name}`,
                  detail: event.detail,
                  name: event.name,
                },
              ],
            }));

            // План обновляется сразу по событию, без вызова модели: патч — это
            // конец исследования, предпросмотр/коммит — конец исправления.
            if (event.kind === "patch") {
              advanceWorkPlan(sessionId, PLAN_NODE_IDS.research, true);
            } else if (event.name === "start_preview" || event.name === "git_commit") {
              advanceWorkPlan(sessionId, PLAN_NODE_IDS.fix, true);
            }
          },
          history: historyRef.current,
          // Хеш плана — метаданные: план на сервере не пересказывается, кэш цел.
          planHash: planDigest(workPlan),
          ...(currentPlanStep && taskPlan
            ? {
                planStep: {
                  seq: currentPlanStep.seq,
                  total: taskPlan.steps.length,
                  title: currentPlanStep.title,
                  instruction: currentPlanStep.instruction,
                },
              }
            : {}),
          contour,
          sessionId,
          patchMode: "propose",
          signal: controller.signal,
          ...(assignment ? { assignment } : {}),
        });

        if (result.stopped) {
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
        historyRef.current = [
          ...historyRef.current,
          { role: "user", content: text },
          { role: "assistant", content: result.text },
        ];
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

        const views = toPatchViews(result.patches, DEFAULT_PATCH_FILE);
        const proposed: PatchEntry[] = [];
        result.patches.forEach((patch, index) => {
          const view = views[index];
          if (view) proposed.push({ view, patch, status: "pending" });
        });

        if (proposed.length > 0) {
          setPatches((previous) => [...previous, ...proposed]);
          void ide.refreshGit();
        }

        // План: исследование закрыто, дальше исправление. Если правок нет,
        // исправление тоже закрыто — агент ответил текстом.
        advanceWorkPlan(sessionId, PLAN_NODE_IDS.research, true);
        if (proposed.length === 0) {
          advanceWorkPlan(sessionId, PLAN_NODE_IDS.fix, true);
        }

        // Общий план из KV двигается тем же событием, но только по серверу:
        // клиент не может «нарисовать» прогресс, которого нет в хранилище.
        if (currentPlanStep) {
          void advanceAgentPlan(
            sessionId,
            currentPlanStep.id,
            result.text ? result.text.slice(0, 500) : null,
          );
        }

        appendToAgent(agentId, (item) => ({
          ...item,
          text: [
            result.text ||
              (proposed.length > 0
                ? "Правки готовы — проверьте диффы ниже."
                : "Задача выполнена."),
          ]
            .filter(Boolean)
            .join("\n\n"),
          status: "done",
        }));

        // Отчёт преподавателю: запрос, ответ и шаги этого хода.
        appendAgentTurn(sessionId, {
          request: text,
          response:
            result.text ||
            (proposed.length > 0
              ? "Правки готовы — проверьте диффы ниже."
              : "Задача выполнена."),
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
        setIsRunning(false);
      }
    },
    [appendToAgent, assignment, contour, globalPlan, ide, isRunning, policyMd, sessionId, skeletonText, step],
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
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setItems([]);
    setPatches([]);
    setError(null);
    historyRef.current = [];
    setMemoryCount(0);
    // «Новая задача» — чистая память и чистый план: старое облако этой сессии
    // больше не нужно, канвас не должен показывать прошлый маршрут.
    clearWorkPlan(sessionId);
    void resetAgentPlan(sessionId);
    void clearRemoteHistory(sessionId);
  }, [sessionId]);

  const summary = patchSummary(patches.map((item) => item.view));
  const pendingCount = patches.filter((item) => item.status === "pending").length;
  // Кнопка показывает общий план из KV; до его генерации — локальный план хода.
  const activePlanProgress = globalPlan?.progress ?? planProgress;
  const planLabel = activePlanProgress
    ? `План ${activePlanProgress.done}/${activePlanProgress.total}`
    : "План";

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border/60">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/60 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">Агент</h2>
          <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
            {profile.title} · инструментов {profile.tools.length} · правки подтверждает человек
            {assignment ? ` · задание: ${assignment.title}` : ""}
            {memoryCount > 0 ? ` · память: ${memoryCount} сообщ.` : ""}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenPlan}
            className="rounded-lg border border-border/60 px-2 py-1 text-[11px] font-medium transition-colors hover:bg-muted"
            title="План работы агента"
          >
            {planLabel}
          </button>
          {!isRunning && lastPrompt && items.length > 0 ? (
            <button
              type="button"
              onClick={() => void submit(lastPrompt)}
              className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              повторить
            </button>
          ) : null}
          {items.length > 0 ? (
            <button
              type="button"
              onClick={reset}
              className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              новая задача
            </button>
          ) : (
            <p className="text-[11px] text-muted-foreground">диффы применяются вручную</p>
          )}
        </div>
      </div>

      {budget && !assignment ? (
        <BudgetMeter
          budget={budget}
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
        items={items}
        empty={
          <div className="space-y-3">
            <p className="text-sm leading-6 text-muted-foreground">
              Агент читает файлы, работает в терминале и git, но правки возвращает диффами:
              применить их или отклонить решаешь ты. План работы — на кнопке «План».
            </p>
            <div className="flex flex-wrap gap-2">
              {QUICK_TASKS.map((task) => (
                <button
                  key={task}
                  type="button"
                  onClick={() => void submit(task)}
                  disabled={isRunning}
                  className="rounded-full border border-border/60 px-3 py-1 text-left text-[11px] leading-5 text-muted-foreground transition-colors hover:border-border hover:text-foreground disabled:opacity-50"
                >
                  {task}
                </button>
              ))}
            </div>
          </div>
        }
      />

      {patches.length > 0 ? (
        <div className="space-y-2 border-t border-border/60 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium">
              Предложенные правки · {summary.files.length} файл(ов), −{summary.removed} +{summary.added}
            </p>
            <button
              type="button"
              onClick={() => void applyAll()}
              disabled={pendingCount === 0}
              className="text-[11px] text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-40"
            >
              Применить все{pendingCount > 0 ? ` (${pendingCount})` : ""}
            </button>
          </div>

          <div className="max-h-72 space-y-2 overflow-auto pr-1">
            {patches.map((entry) => (
              <DiffCard
                key={entry.view.id}
                view={entry.view}
                status={entry.status}
                error={entry.error}
                disabled={isRunning}
                onApply={(view) => void apply(view)}
                onReject={reject}
              />
            ))}
          </div>
        </div>
      ) : null}

      {usageLog.length > 0 ? (
        <div className="border-t border-border/60 p-3">
          <UsageMeter totals={totals} usageLog={usageLog} isStreaming={isRunning} />
        </div>
      ) : null}

      {error ? (
        <p className="mx-4 mb-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs leading-5 text-destructive">
          {error}
        </p>
      ) : null}

      <ChatComposer
        value={draft}
        onChange={setDraft}
        onSubmit={() => void submit(draft)}
        streaming={isRunning}
        onStop={stop}
        placeholder="Что сделать в проекте? Агент вернёт диффы — применишь сам."
        footnote={
          step
            ? `контекст шага: ${step.title}${planProgress ? ` · план ${planProgress.done}/${planProgress.total}` : ""}`
            : "без привязки к шагу"
        }
        submitLabel="Запустить"
        streamingLabel="работаю…"
      />
    </section>
  );
}
