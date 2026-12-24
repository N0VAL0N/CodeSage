"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { requestBrowserPlan, requestBrowserReport } from "@/lib/client/browser-agent";
import {
  createDomBridge,
  type DomBridge,
  type FrameTarget,
} from "@/lib/ide/browser/bridge";
import {
  DEVICE_PROFILES,
  type DeviceMode,
  type SnapshotPayload,
} from "@/lib/ide/browser/protocol";
import { runBrowserPlan, type StepOutcome } from "@/lib/ide/browser/run";
import { summarizeSnapshot } from "@/lib/ide/browser/snapshot";

export type BrowserAgentPhase = "idle" | "snapshot" | "plan" | "run" | "report" | "done";

/** Минимальный контракт iframe: нужен только inline-style для эмуляции viewport. */
export interface ViewportTarget {
  style: {
    width: string;
    height: string;
    maxWidth: string;
    margin: string;
  };
}

export interface BrowserAgentApi {
  phase: BrowserAgentPhase;
  isRunning: boolean;
  steps: StepOutcome[];
  report: string | null;
  error: string | null;
  /** Замечания к плану: модель предложила шаг, который мы отбросили. */
  notes: string[];
  device: DeviceMode;
  /** Регистрирует iframe предпросмотра; `null` — панель закрыта. */
  attach: (frame: FrameTarget | null, viewport?: ViewportTarget | null) => void;
  setDevice: (device: DeviceMode) => void;
  run: (task: string, device?: DeviceMode) => Promise<void>;
  /** Снимок для агента (инструмент browser_snapshot); `null` — предпросмотра нет. */
  readSnapshot: (device?: DeviceMode) => Promise<string | null>;
}

const NO_PREVIEW = "Предпросмотр не открыт: собери проект и открой панель предпросмотра.";

/**
 * Сценарный прогон предпросмотра.
 *
 * Порядок один и тот же: снимок DOM → ОДИН вызов модели за планом → прогон
 * плана harness'ом → ОДИН вызов модели за отчётом. Шаги между собой модель не
 * видит, поэтому стоимость не растёт от числа кликов. Снимок после каждого
 * действия обновляется молча — это локальная операция.
 */
export function useBrowserAgent(): BrowserAgentApi {
  const bridgeRef = useRef<DomBridge | null>(null);
  const viewportRef = useRef<ViewportTarget | null>(null);
  const [phase, setPhase] = useState<BrowserAgentPhase>("idle");
  const [steps, setSteps] = useState<StepOutcome[]>([]);
  const [report, setReport] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [device, setDeviceState] = useState<DeviceMode>("desktop");

  const deviceRef = useRef<DeviceMode>("desktop");

  /** Размер iframe — и есть viewport для media queries предпросмотра. */
  const applyDevice = useCallback((next: DeviceMode) => {
    deviceRef.current = next;
    setDeviceState(next);
    const target = viewportRef.current;
    if (!target) return;

    const profile = DEVICE_PROFILES[next];
    target.style.width = profile.width ? `${profile.width}px` : "";
    target.style.height = profile.height ? `${profile.height}px` : "";
    target.style.maxWidth = profile.width ? `${profile.width}px` : "";
    target.style.margin = profile.width ? "0 auto" : "";
  }, []);

  // Зависимости от `device` здесь быть не должно: смена Desktop/Mobile
  // пересоздавала бы `attach`, а эффект очистки в PreviewPane отцеплял бы
  // живой мост при каждом переключении.
  const attach = useCallback(
    (frame: FrameTarget | null, viewport?: ViewportTarget | null) => {
      bridgeRef.current?.dispose();
      bridgeRef.current = createDomBridge(frame);
      viewportRef.current = viewport ?? null;
      applyDevice(deviceRef.current);
    },
    [applyDevice],
  );

  useEffect(
    () => () => {
      bridgeRef.current?.dispose();
      bridgeRef.current = null;
      viewportRef.current = null;
    },
    [],
  );

  const takeSnapshot = useCallback(async (bridge: DomBridge): Promise<SnapshotPayload | null> => {
    const reply = await bridge.send("snapshot");
    if (!reply.ok || !reply.result) return null;
    return reply.result as SnapshotPayload;
  }, []);

  /** Дать браузеру пересчитать layout после смены ширины iframe. */
  const settleViewport = useCallback(async () => {
    await new Promise<void>((resolve) => {
      if (typeof requestAnimationFrame !== "function") {
        resolve();
        return;
      }
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
  }, []);

  const readSnapshot = useCallback(
    async (nextDevice?: DeviceMode): Promise<string | null> => {
      const bridge = bridgeRef.current;
      if (!bridge) return null;

      if (nextDevice) {
        applyDevice(nextDevice);
        await settleViewport();
      }

      const payload = await takeSnapshot(bridge);
      return payload ? summarizeSnapshot(payload).text : null;
    },
    [applyDevice, settleViewport, takeSnapshot],
  );

  const run = useCallback(
    async (task: string, nextDevice?: DeviceMode) => {
      const bridge = bridgeRef.current;
      const trimmed = task.trim();
      if (!trimmed) return;

      setSteps([]);
      setReport(null);
      setNotes([]);

      if (!bridge) {
        setError(NO_PREVIEW);
        return;
      }

      setError(null);

      try {
        setPhase("snapshot");
        if (nextDevice) {
          applyDevice(nextDevice);
          await settleViewport();
        }
        const payload = await takeSnapshot(bridge);
        if (!payload) {
          setError("Предпросмотр не ответил на снимок: пересобери проект и попробуй снова.");
          setPhase("idle");
          return;
        }

        setPhase("plan");
        const planned = await requestBrowserPlan(trimmed, summarizeSnapshot(payload).text);
        setNotes(planned.problems);

        if (planned.steps.length === 0) {
          setError(planned.problems.join("; ") || "Модель не предложила ни одного шага.");
          setPhase("idle");
          return;
        }

        setPhase("run");
        const result = await runBrowserPlan(
          planned.steps,
          (action, args) => bridge.send(action, args),
          {
            refresh: async () => {
              // Тихо: модели этот снимок не нужен, он лишь обновляет ссылки [N].
              await bridge.send("snapshot");
            },
            onStep: (outcome) => setSteps((previous) => [...previous, outcome]),
          },
        );

        setPhase("report");
        const text = await requestBrowserReport(trimmed, planned.steps, result.log);
        setReport(text);
        setPhase("done");
      } catch (cause: unknown) {
        setError(cause instanceof Error ? cause.message : String(cause));
        setPhase("idle");
      }
    },
    [applyDevice, settleViewport, takeSnapshot],
  );

  return {
    phase,
    isRunning: phase !== "idle" && phase !== "done",
    steps,
    report,
    error,
    notes,
    device,
    attach,
    setDevice: applyDevice,
    run,
    readSnapshot,
  };
}
