"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";

import { buildAntiCheatSummary, type AntiCheatSummary } from "@/lib/classes/anti-cheat";

interface Counters {
  pasteCount: number;
  pasteChars: number;
  copyCount: number;
}

/**
 * События копирования/вставки в браузере — единственный анти-чит, который
 * работает без вторжения в код студента. Хук не блокирует действия и не
 * отправляет данные сам: снимок уходит только вместе со сдачей.
 */
export function useAssignmentMonitor(enabled: boolean) {
  // Ноль до эффекта: Date.now() в рендере нарушает правила React.
  const startedAtRef = useRef(0);
  const countersRef = useRef<Counters>({ pasteCount: 0, pasteChars: 0, copyCount: 0 });

  useEffect(() => {
    if (!enabled) return;

    startedAtRef.current = Date.now();
    countersRef.current = { pasteCount: 0, pasteChars: 0, copyCount: 0 };

    const onCopy = () => {
      countersRef.current.copyCount += 1;
    };

    const onPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData("text") ?? "";
      countersRef.current.pasteCount += 1;
      countersRef.current.pasteChars += text.length;
    };

    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("paste", onPaste);

    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("paste", onPaste);
    };
  }, [enabled]);

  const getSummary = useCallback((): AntiCheatSummary | null => {
    if (!enabled) return null;
    return buildAntiCheatSummary({
      startedAt: startedAtRef.current || Date.now(),
      finishedAt: Date.now(),
      ...countersRef.current,
    });
  }, [enabled]);

  return useMemo(() => ({ getSummary }), [getSummary]);
}
