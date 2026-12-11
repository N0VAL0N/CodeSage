"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { DiffCard, type PatchStatus } from "@/components/project/DiffCard";
import { BudgetMeter } from "@/components/project/BudgetMeter";
import type { IdeEngineApi } from "@/hooks/use-ide-engine";
import { clearRemoteHistory, loadRemoteHistory } from "@/lib/client/agent-session";
import { getActiveCode } from "@/lib/client/editor-state";
import { applyPatchEntry } from "@/lib/client/patch-apply";
import type { BudgetState } from "@/lib/core/agent/budget";
import type { AgentMessage } from "@/lib/core/agent/history";
import { runAgent } from "@/lib/core/agent/runner";
import { buildContext } from "@/lib/core/context/builder";
import { patchSummary, toPatchViews, type PatchView } from "@/lib/core/diff/view";
import { getProfile, type ContourId } from "@/lib/core/profiles";
import type { CodePatch, PlanStep } from "@/lib/core/types";
import { cn } from "@/lib/utils";

/** Патч без пути в ответе модели применяется к точке входа — как и в runAgent. */
const DEFAULT_PATCH_FILE = "src/App.tsx";

const QUICK_TASKS = [
  "Что в этом проекте стоит улучшить в первую очередь? Предложи правку.",
  "Найди обработку ошибок и предложи минимальный патч.",
  "Обнови README: коротко опиши проект и как его запустить.",
] as const;

interface AgentPanelProps {
  ide: IdeEngineApi;
  sessionId: string;
  skeletonText: string;
  policyMd?: string;
  contour: ContourId;
  step: PlanStep | null;
}

interface AgentEntry {
  id: string;
  role: "user" | "agent";
  text: string;
  status: "streaming" | "done" | "error";
}

interface PatchEntry {
  view: PatchView;
  patch: CodePatch;
  status: PatchStatus;
  error?: string;
}

/**
 * Агент с инструментами (файлы, терминал, git) поверх той же песочницы, что и
 * наставник. В отличие от `/playground` здесь нет «лога как единственного
 * вывода»: текст, диффы и история — отдельные элементы интерфейса.
 */
export function AgentPanel({ ide, sessionId, skeletonText, policyMd, contour, step }: AgentPanelProps) {
  const [entries, setEntries] = useState<AgentEntry[]>([]);
  const [patches, setPatches] = useState<PatchEntry[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [memoryCount, setMemoryCount] = useState(0);
  // Дневная квота: приходит с сервера, общий счётчик с наставником.
  const [budget, setBudget] = useState<BudgetState | null>(null);

  const seqRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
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

      const restored: AgentEntry[] = [];
      remote.messages.forEach((message, index) => {
        if (message.role !== "user" && message.role !== "assistant") return;
        const text = typeof message.content === "string" ? message.content.trim() : "";
        if (text.length === 0) return;

        restored.push({
          id: `remote-${index}`,
          role: message.role === "user" ? "user" : "agent",
          text,
          status: "done",
        });
      });

      if (restored.length > 0) setEntries((previous) => (previous.length > 0 ? previous : restored));
    })();

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [entries, patches]);

  const submit = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || isRunning) return;

      setDraft("");
      setError(null);
      setLog([]);

      const agentId = `agent-${seqRef.current + 1}`;
      const userId = `user-${seqRef.current + 2}`;
      seqRef.current += 2;

      setEntries((previous) => [
        ...previous,
        { id: userId, role: "user", text, status: "done" },
        { id: agentId, role: "agent", text: "", status: "streaming" },
      ]);
      setIsRunning(true);

      try {
        const engine = await ide.getEngine();
        const active = getActiveCode();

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
          onChunk: (chunk) => setLog((previous) => [...previous, chunk]),
          history: historyRef.current,
          contour,
          sessionId,
          patchMode: "propose",
        });

        // Ход диалога — в короткую память: следующий запрос увидит предыдущие.
        historyRef.current = [
          ...historyRef.current,
          { role: "user", content: text },
          { role: "assistant", content: result.text },
        ];
        setMemoryCount(historyRef.current.length);
        // Остаток квоты — из последнего ответа сервера (может отсутствовать без KV).
        if (result.budget) setBudget(result.budget);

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

        setEntries((previous) =>
          previous.map((entry) =>
            entry.id === agentId
              ? {
                  ...entry,
                  text: [
                    result.text ||
                      (proposed.length > 0
                        ? "Правки готовы — проверьте диффы ниже."
                        : "Задача выполнена."),
                    // Честно: текст ниже — отчёт «что успел», а не готовая работа.
                    result.truncated
                      ? "⚠ Агент упёрся в лимит шагов: это отчёт о том, что успел сделать. Запустите задачу ещё раз или сузьте формулировку."
                      : "",
                  ]
                    .filter(Boolean)
                    .join("\n\n"),
                  status: "done",
                }
              : entry,
          ),
        );
      } catch (cause) {
        const detail = cause instanceof Error ? cause.message : String(cause);
        setError(detail);
        setEntries((previous) =>
          previous.map((entry) =>
            entry.id === agentId ? { ...entry, text: detail, status: "error" } : entry,
          ),
        );
      } finally {
        setIsRunning(false);
      }
    },
    [contour, ide, isRunning, policyMd, sessionId, skeletonText, step],
  );

  const apply = useCallback(
    async (view: PatchView) => {
      const entry = patches.find((item) => item.view.id === view.id);
      if (!entry || entry.status !== "pending") return;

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
      }
    },
    [ide, patches],
  );

  const applyAll = useCallback(async () => {
    const pending = patches.filter((item) => item.status === "pending");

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
    }
  }, [ide, patches]);

  const reject = useCallback((view: PatchView) => {
    setPatches((previous) =>
      previous.map((item) =>
        item.view.id === view.id ? { ...item, status: "rejected" } : item,
      ),
    );
  }, []);

  const reset = useCallback(() => {
    setEntries([]);
    setPatches([]);
    setLog([]);
    setError(null);
    historyRef.current = [];
    setMemoryCount(0);
    // «Новая задача» — чистая память: старое облако этой сессии больше не нужно.
    void clearRemoteHistory(sessionId);
  }, [sessionId]);

  const summary = patchSummary(patches.map((item) => item.view));
  const pendingCount = patches.filter((item) => item.status === "pending").length;


  return (
    <section className="flex min-h-[30rem] flex-1 flex-col rounded-2xl border border-border/60">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/60 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">Агент</h2>
          <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
            {profile.title} · инструментов {profile.tools.length} · правки подтверждает человек
            {memoryCount > 0 ? ` · память: ${memoryCount} сообщ.` : ""}
          </p>
        </div>
        {entries.length > 0 ? (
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

      {budget ? (
        <BudgetMeter
          budget={budget}
          note={`Квота общая с наставником. Шагов на задачу: ${profile.limits.maxToolRounds}.`}
          className="mx-4 mt-3"
        />
      ) : null}

      <div ref={scrollRef} className="flex-1 space-y-4 overflow-auto px-4 py-4">
        {entries.length === 0 ? (
          <div className="space-y-3">
            <p className="text-sm leading-6 text-muted-foreground">
              Агент читает файлы, работает в терминале и git, но правки возвращает диффами:
              применить их или отклонить решаешь ты.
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
        ) : null}

        {entries.map((entry) => (
          <div
            key={entry.id}
            className={cn(
              "flex flex-col gap-1",
              entry.role === "user" ? "items-end" : "items-start",
            )}
          >
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {entry.role === "user" ? "ты" : "агент"}
            </p>
            <div
              className={cn(
                "max-w-[92%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm leading-6",
                entry.role === "user"
                  ? "bg-muted text-foreground"
                  : entry.status === "error"
                    ? "border border-destructive/40 bg-destructive/10 text-destructive"
                    : "border border-border/60",
              )}
            >
              {entry.text.length > 0 ? entry.text : null}
              {entry.status === "streaming" && entry.text.length === 0 ? (
                <span className="inline-block animate-pulse text-muted-foreground">…</span>
              ) : null}
            </div>
          </div>
        ))}


        {patches.length > 0 ? (
          <div className="space-y-2">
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
        ) : null}

        {log.length > 0 ? (
          <details className="rounded-xl border border-border/60 px-3 py-2">
            <summary className="cursor-pointer text-[11px] text-muted-foreground">
              Журнал агента · {log.length} строк
            </summary>
            <div className="mt-2 max-h-40 space-y-1 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-5 text-muted-foreground">
              {log.map((line, index) => (
                <p key={`${index}-${line.slice(0, 8)}`}>{line}</p>
              ))}
            </div>
          </details>
        ) : null}
      </div>

      {error ? (
        <p className="mx-4 mb-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs leading-5 text-destructive">
          {error}
        </p>
      ) : null}

      <div className="border-t border-border/60 p-3">
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submit(draft);
            }
          }}
          rows={2}
          placeholder="Что сделать в проекте? Агент вернёт диффы — применишь сам."
          className="w-full resize-none rounded-xl border border-border/60 bg-background p-3 text-sm leading-6 outline-none focus-visible:border-ring"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="text-[11px] leading-5 text-muted-foreground">
            {step ? `контекст шага: ${step.title}` : "без привязки к шагу"}
          </p>
          <button
            type="button"
            onClick={() => void submit(draft)}
            disabled={isRunning || draft.trim().length === 0}
            className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity disabled:opacity-40"
          >
            {isRunning ? "работаю…" : "Запустить"}
          </button>
        </div>
      </div>
    </section>
  );
}

