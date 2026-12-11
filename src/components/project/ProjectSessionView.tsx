"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

import { AgentPanel } from "@/components/project/AgentPanel";
import { ChatTabs, type ChatTab } from "@/components/project/ChatTabs";
import { ContourSelect } from "@/components/project/ContourSelect";
import { HistoryPanel } from "@/components/project/HistoryPanel";
import { MentorChat } from "@/components/project/MentorChat";
import { PlanPanel } from "@/components/project/PlanPanel";
import { SandboxPanel } from "@/components/project/SandboxPanel";
import { SkeletonPanel } from "@/components/project/SkeletonPanel";
import { UsageMeter } from "@/components/project/UsageMeter";
import { Button } from "@/components/ui/button";
import { useIdeEngine } from "@/hooks/use-ide-engine";
import { useMentorChat } from "@/hooks/use-mentor-chat";
import { usePlan } from "@/hooks/use-plan";
import {
  getContourSnapshot,
  getServerContourSnapshot,
  saveContour,
  subscribeContour,
} from "@/lib/client/agent-session";
import { recordCompletedStep } from "@/lib/client/progress";
import {
  clearProjectSource,
  getProjectSource,
  getServerProjectSource,
  subscribeProjectSource,
} from "@/lib/client/project-source";
import { clearProjectSession, type ProjectSession } from "@/lib/client/session-storage";
import type { ContourId } from "@/lib/core/profiles";
import type { PlanStep } from "@/lib/core/types";

const SESSION_EXPIRED = /session not found/i;

/**
 * Активная сессия. Монтируется с key={sessionId}: новая сессия — чистый чат и чистый план.
 */
export function ProjectSessionView({ session }: { session: ProjectSession }) {
  const chat = useMentorChat(session.sessionId);
  const plan = usePlan(session.sessionId);
  // Движок один на воркспейс: им пользуются песочница, агент, история и шапка.
  const ide = useIdeEngine();

  const [tab, setTab] = useState<ChatTab>("mentor");

  // Контур — внешний стор: сохранённый выбор появляется после гидратации сам,
  // setState в эффекте здесь не нужен и запрещён правилами линтера.
  const contour = useSyncExternalStore(
    subscribeContour,
    getContourSnapshot,
    getServerContourSnapshot,
  );

  const handleContourChange = useCallback((next: ContourId) => {
    saveContour(next);
  }, []);

  // Исходники лежат в памяти вкладки, а не в снапшоте сессии: подписываемся на
  // внешний стор, чтобы SSR и клиент рисовали одно и то же без setState в эффекте.
  const sourceFiles = useSyncExternalStore(
    subscribeProjectSource,
    () => getProjectSource(session.sessionId),
    getServerProjectSource,
  );

  const { send } = chat;
  const { complete, refresh } = plan;
  const { openFolder, saveFolder } = ide;

  const handleReset = useCallback(() => {
    clearProjectSource(session.sessionId);
    clearProjectSession();
  }, [session.sessionId]);

  const handleOpenFolder = useCallback(() => {
    void openFolder();
  }, [openFolder]);

  const handleSaveFolder = useCallback(() => {
    void saveFolder();
  }, [saveFolder]);

  const handleAskStep = useCallback(
    (target: PlanStep) => {
      void send(`Разберём шаг «${target.title}». ${target.instruction}`, target.id);
    },
    [send],
  );

  const handleCompleteStep = useCallback(
    (target: PlanStep) => {
      void (async () => {
        const outcome = await complete(target);
        if (!outcome) return;

        // XP пишем сразу: прогресс на /app не должен ждать перезагрузки.
        recordCompletedStep({ key: outcome.step?.key ?? target.key, xp: outcome.awardedXp });
        await refresh();
      })();
    },
    [complete, refresh],
  );

  const expired = SESSION_EXPIRED.test(chat.error ?? "") || SESSION_EXPIRED.test(plan.error ?? "");

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[11px] text-muted-foreground">
            сессия {session.sessionId.slice(0, 8)}
          </p>
          <h1 className="mt-2 truncate text-2xl font-semibold tracking-tight">{session.name}</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {session.files} файлов · префикс ~{session.estimatedTokens} токенов ·{" "}
            {(session.totalBytes / 1024).toFixed(0)} КБ прочитано локально
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <ContourSelect value={contour} onChange={handleContourChange} />
          <div className="flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {ide.folderName ? `папка «${ide.folderName}»` : "папка на диске"}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleOpenFolder}
                title="Открыть папку проекта на диске (Chrome или Edge)"
              >
                Открыть папку
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleSaveFolder}
                disabled={!ide.folderName}
                title="Записать правки из песочницы обратно в папку"
              >
                Записать в папку
              </Button>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={handleReset}>
            Другой проект
          </Button>
        </div>
      </div>

      {expired ? (
        <div className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm leading-6 text-destructive">
          Сессия не найдена: сервер не смог восстановить проект из локального снапшота (его нет
          в localStorage этого браузера). Загрузи проект заново — скелет соберётся из тех же
          файлов.
        </div>
      ) : null}

      <div className="mt-6 grid flex-1 items-start gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <PlanPanel
            step={plan.step}
            progress={plan.progress}
            unit={plan.unit}
            source={plan.source}
            attempts={plan.attempts}
            hintLevel={plan.hintLevel}
            hint={plan.hint}
            completed={plan.completed}
            isLoading={plan.isLoading}
            error={plan.error}
            onRefresh={() => void plan.refresh()}
            onComplete={handleCompleteStep}
            onAsk={handleAskStep}
          />
          <SkeletonPanel
            skeletonText={session.skeletonText}
            masks={session.masks}
            policyMd={session.policyMd}
            estimatedTokens={session.estimatedTokens}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-6">
          <ChatTabs
            active={tab}
            onChange={setTab}
            mentorBadge={chat.messages.length > 0 ? String(chat.messages.length) : null}
          />

          {tab === "mentor" ? (
            <>
              <MentorChat
                messages={chat.messages}
                isStreaming={chat.isStreaming}
                error={chat.error}
                step={plan.step}
                attempt={chat.attempt}
                onSend={(message, stepId) => void send(message, stepId)}
                onStop={chat.stop}
              />
              <UsageMeter
                totals={chat.totals}
                usageLog={chat.usageLog}
                isStreaming={chat.isStreaming}
              />
            </>
          ) : (
            <AgentPanel
              ide={ide}
              sessionId={session.sessionId}
              skeletonText={session.skeletonText}
              policyMd={session.policyMd}
              contour={contour}
              step={plan.step}
            />
          )}

          <HistoryPanel
            changes={ide.changes}
            commits={ide.commits}
            onCheckpoint={ide.checkpoint}
            onRefresh={ide.refreshGit}
          />
        </div>
      </div>

      <div className="mt-6">
        <SandboxPanel ide={ide} files={sourceFiles} projectName={session.name} />
      </div>
    </div>
  );
}
