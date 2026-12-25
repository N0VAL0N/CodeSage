"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import type { BrowserAgentApi, BrowserAgentPhase } from "@/hooks/use-browser-agent";
import { cn } from "@/lib/utils";

const PHASE_LABEL: Record<BrowserAgentPhase, string> = {
  idle: "Прогнать",
  snapshot: "Снимаю DOM…",
  plan: "Планирую…",
  run: "Прогоняю…",
  report: "Готовлю отчёт…",
  done: "Прогнать",
};

interface PreviewPaneProps {
  preview: string | null;
  isBuilding: boolean;
  onBuild: () => void;
  /** Сценарный прогон: один вызов модели за планом, дальше — harness. */
  agent: BrowserAgentApi;
  /** В учебном режиме и режиме задания браузерный агент недоступен. */
  scenarioEnabled?: boolean;
}

/**
 * Предпросмотр собранного проекта в iframe плюс сценарный прогон.
 *
 * Сценарий — это не «чат с агентом по шагам»: модель один раз ставит план, шаги
 * исполняет мост `postMessage` внутри iframe, а модель получает только сжатый
 * журнал. Поэтому пользователь видит каждый шаг, а платит за два вызова.
 *
 * Сборка идёт в браузере (esbuild-wasm), поэтому ни один файл проекта не уходит
 * на сервер. Статус сборки объявляется через `role="status"` в шапке центральной
 * панели, а не строкой в логе.
 */
export function PreviewPane({
  preview,
  isBuilding,
  onBuild,
  agent,
  scenarioEnabled = true,
}: PreviewPaneProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [scenario, setScenario] = useState("");
  const [expanded, setExpanded] = useState(false);
  const { attach } = agent;

  // При закрытии вкладки или пересборке предпросмотра мост должен исчезнуть:
  // иначе browser_snapshot шлёт сообщения в уже размонтированный iframe.
  useEffect(() => {
    if (!preview) return;
    return () => {
      attach(null, null);
    };
  }, [attach, preview]);

  useEffect(() => {
    if (!expanded || !preview) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [expanded, preview]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void agent.run(scenario);
  }

  if (!preview) {
    return (
      <div className="flex min-h-[24rem] flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border/60 p-6 text-center">
        <p className="max-w-sm text-xs leading-5 text-muted-foreground">
          Предпросмотр ещё не собран. Точка входа — <span className="font-mono">src/main.tsx</span>{" "}
          или <span className="font-mono">src/App.tsx</span>, React подтягивается с esm.sh.
        </p>
        <Button size="sm" onClick={onBuild} disabled={isBuilding}>
          {isBuilding ? "Собираю…" : "Собрать и запустить"}
        </Button>
      </div>
    );
  }

  const content = (
    <div
      className={cn(
        "flex flex-col gap-2",
        expanded
          ? "fixed inset-0 z-[80] h-dvh min-h-0 w-screen overflow-hidden border border-border/60 bg-background p-3 shadow-2xl sm:p-5"
          : "min-h-[24rem] flex-1",
      )}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
          Предпросмотр{expanded ? " · на весь экран" : ""}
        </p>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-border/60 p-0.5">
            {(["desktop", "mobile"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => agent.setDevice(mode)}
                aria-pressed={agent.device === mode}
                className={
                  agent.device === mode
                    ? "rounded-md bg-foreground px-2 py-0.5 text-[10px] font-medium text-background"
                    : "rounded-md px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground"
                }
              >
                {mode === "desktop" ? "Desktop" : "Mobile"}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-pressed={expanded}
            className="rounded-lg border border-border/60 px-2 py-1 text-[10px] text-muted-foreground transition-colors hover:text-foreground"
          >
            {expanded ? "Свернуть" : "На весь экран"}
          </button>
          <button
            type="button"
            onClick={onBuild}
            disabled={isBuilding}
            className="text-[11px] text-muted-foreground underline-offset-4 hover:underline disabled:opacity-50"
          >
            {isBuilding ? "пересобираю…" : "пересобрать"}
          </button>
        </div>
      </div>

      <iframe
        ref={frameRef}
        srcDoc={preview}
        title="Предпросмотр проекта"
        sandbox="allow-scripts"
        onLoad={() => attach(frameRef.current?.contentWindow ?? null, frameRef.current)}
        className={cn(
          "w-full flex-1 rounded-2xl border border-border/60 bg-background",
          expanded ? "min-h-0" : "min-h-[22rem]",
        )}
      />

      {scenarioEnabled ? (
        <div className="flex shrink-0 flex-col gap-2">
          <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
            <label htmlFor="browser-scenario" className="sr-only">
              Сценарий проверки
            </label>
            <input
              id="browser-scenario"
              value={scenario}
              onChange={(event) => setScenario(event.target.value)}
              placeholder="Сценарий: добавить товар и проверить счётчик"
              disabled={agent.isRunning}
              className="min-w-[12rem] flex-1 rounded-xl border border-border/60 bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={agent.isRunning || scenario.trim().length === 0}
            >
              {PHASE_LABEL[agent.phase]}
            </Button>
          </form>

          {agent.steps.length > 0 ? (
            <ol aria-live="polite" className="space-y-0.5 text-[11px] leading-5 text-muted-foreground">
              {agent.steps.map((step) => (
                <li key={step.index} className="flex min-w-0 gap-1.5">
                  <span aria-hidden="true" className={step.ok ? "text-foreground" : "text-destructive"}>
                    {step.ok ? "✓" : "✗"}
                  </span>
                  <span className="shrink-0">{step.label}</span>
                  {step.detail !== "ок" ? <span className="truncate">— {step.detail}</span> : null}
                </li>
              ))}
            </ol>
          ) : null}

          {agent.notes.length > 0 ? (
            <p className="text-[11px] leading-5 text-muted-foreground">
              План: {agent.notes.join("; ")}
            </p>
          ) : null}

          {agent.report ? (
            <p
              role="status"
              className="rounded-xl border border-border/60 bg-muted/40 p-2 text-xs leading-5 text-foreground"
            >
              {agent.report}
            </p>
          ) : null}

          {agent.error ? (
            <p role="alert" className="text-[11px] leading-5 text-destructive">
              {agent.error}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="shrink-0 rounded-xl border border-border/60 bg-muted/30 px-3 py-2 text-[11px] leading-5 text-muted-foreground">
          Браузерный агент в учебном режиме недоступен: сборка и предпросмотр работают, а
          проверять задание помогает наставник.
        </p>
      )}
    </div>
  );

  // Портал выносит полноэкранный предпросмотр из правой колонки: иначе
  // фиксированный слой обрезается скроллом минималистичной панели.
  if (expanded && typeof document !== "undefined") {
    return createPortal(content, document.body);
  }

  return content;
}
