"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { clearChatItems, loadChatItems, saveChatItems } from "@/lib/client/chat-storage";
import { appendMentorTurn } from "@/lib/client/agent-report";
import { getActiveCode } from "@/lib/client/editor-state";
import { drainSse } from "@/lib/client/sse";
import { readProjectEnvelope } from "@/lib/client/session-storage";
import type { BudgetState } from "@/lib/core/agent/budget";
import {
  addUsage,
  cacheHitRate,
  emptyUsage,
  estimateCostUsd,
  normalizeUsage,
  type Usage,
} from "@/lib/client/usage";

export interface ChatMessage {
  id: string;
  role: "user" | "mentor";
  text: string;
  /** Reasoning-дельта модели: показывается в свёрнутом блоке, не в ответе. */
  thinking?: string;
  status: "streaming" | "done" | "error";
}

export interface UsageEntry extends Usage {
  index: number;
  hitRate: number;
  costUsd: number;
}

/** Попытка на шаге: сервер считает её из плана и присылает вместе со стримом. */
export interface MentorAttempt {
  stepId: string | null;
  attempts: number;
  hintLevel: number;
  hint: string | null;
  exhausted: boolean;
  nextStepTitle: string | null;
}

/** Сколько кода студента отправляем: сервер всё равно обрежет до 6000. */
const MAX_CODE_CHARS = 6_000;

const USAGE_LOG_LIMIT = 12;

/**
 * Чат с наставником поверх SSE (/api/mentor/chat).
 * Отдаёт сообщения, признаки стрима и статистику по токенам/кэшу.
 */
export function useMentorChat(sessionId: string | null, assignmentId?: string | null) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [totals, setTotals] = useState<Usage>(emptyUsage);
  const [usageLog, setUsageLog] = useState<UsageEntry[]>([]);
  const [attempt, setAttempt] = useState<MentorAttempt | null>(null);
  const [budget, setBudget] = useState<BudgetState | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);
  const messageSeqRef = useRef(0);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;

    // localStorage читаем после первого рендера: SSR и клиент совпадают,
    // а диалог восстанавливается следующим тиком.
    void Promise.resolve().then(() => {
      if (cancelled) return;
      const saved = loadChatItems<ChatMessage>(sessionId, "mentor");
      if (saved.length > 0) {
        setMessages(saved);
        messageSeqRef.current = saved.length;
      }
    });

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId || messages.length === 0) return;
    saveChatItems(sessionId, "mentor", messages);
  }, [messages, sessionId]);

  const patchMessage = useCallback((id: string, patch: (message: ChatMessage) => ChatMessage) => {
    setMessages((prev) => prev.map((message) => (message.id === id ? patch(message) : message)));
  }, []);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    streamingRef.current = false;
    setMessages([]);
    setUsageLog([]);
    setTotals(emptyUsage());
    setAttempt(null);
    setBudget(null);
    setError(null);
    setIsStreaming(false);
    if (sessionId) clearChatItems(sessionId, "mentor");
  }, [sessionId]);

  const send = useCallback(
    async (raw: string, stepId?: string | null) => {
      const text = raw.trim();
      if (!text || !sessionId || streamingRef.current) return;

      const mentorId = `mentor-${messageSeqRef.current + 1}`;
      const userId = `user-${messageSeqRef.current + 2}`;
      messageSeqRef.current += 2;
      const requestIndex = requestSeqRef.current + 1;
      requestSeqRef.current = requestIndex;

      setError(null);
      setMessages((prev) => [
        ...prev,
        { id: userId, role: "user", text, status: "done" },
        { id: mentorId, role: "mentor", text: "", status: "streaming" },
      ]);

      const controller = new AbortController();
      abortRef.current = controller;
      streamingRef.current = true;
      setIsStreaming(true);

      // Отчёт преподавателю собирается из этого же потока: текст ответа,
      // расход токенов и последняя попытка на шаге наставника.
      let answer = "";
      let lastUsage: Partial<Usage> | null = null;
      let lastAttempt: MentorAttempt | null = null;
      let failure: string | null = null;

      const handleEvent = (event: string, data: string) => {
        if (event === "attempt") {
          try {
            lastAttempt = JSON.parse(data) as MentorAttempt;
            setAttempt(lastAttempt);
          } catch {
            // Событие информативное: без него чат продолжает работать.
          }
          return;
        }

        if (event === "budget") {
          // Остаток недельной квоты после этого ответа; заголовком его не отдать —
          // стрим уже открыт.
          try {
            setBudget(JSON.parse(data) as BudgetState);
          } catch {
            // Без бюджета чат работает: шкала просто не обновится.
          }
          return;
        }

        if (event === "reasoning") {
          let payload: { text?: string } = {};
          try {
            payload = JSON.parse(data) as { text?: string };
          } catch {
            return;
          }
          if (!payload.text) return;
          patchMessage(mentorId, (message) => ({
            ...message,
            thinking: (message.thinking ?? "") + payload.text,
          }));
          return;
        }

        if (event === "message") {
          let payload: { text?: string } = {};
          try {
            payload = JSON.parse(data) as { text?: string };
          } catch {
            return;
          }
          if (!payload.text) return;
          answer += payload.text;
          patchMessage(mentorId, (message) => ({ ...message, text: message.text + payload.text }));
          return;
        }

        if (event === "usage") {
          let payload: Partial<Usage> = {};
          try {
            payload = JSON.parse(data) as Partial<Usage>;
          } catch {
            return;
          }
          const usage = normalizeUsage(payload);
          lastUsage = payload;
          const entry: UsageEntry = {
            ...usage,
            index: requestIndex,
            hitRate: cacheHitRate(usage),
            costUsd: estimateCostUsd(usage),
          };
          setTotals((prev) => addUsage(prev, usage));
          setUsageLog((prev) => [...prev, entry].slice(-USAGE_LOG_LIMIT));
          console.debug("[CodeSage] usage", {
            request: entry.index,
            prompt: usage.promptTokens,
            cacheHit: usage.cacheHitTokens,
            cacheMiss: usage.cacheMissTokens,
            output: usage.completionTokens,
            hitRate: `${Math.round(entry.hitRate * 100)}%`,
            costUsd: entry.costUsd,
          });
          return;
        }

        if (event === "error") {
          let payload: { message?: string } = {};
          try {
            payload = JSON.parse(data) as { message?: string };
          } catch {
            payload = { message: data };
          }
          const detail = payload.message ?? "Ошибка потока";
          setError(detail);
          patchMessage(mentorId, (message) => ({
            ...message,
            status: "error",
            text: message.text || detail,
          }));
        }
      };

      try {
        // Конверт проекта: сервер восстановит сессию, если запрос попал на другой инстанс.
        const project = readProjectEnvelope();
        // Текущий файл из песочницы: наставник опирается на реальный код студента.
        const active = getActiveCode();

        const response = await fetch("/api/mentor/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId,
            message: text,
            stepId: stepId ?? undefined,
            project: project ?? undefined,
            assignmentId: assignmentId ?? undefined,
            code: active?.content.slice(0, MAX_CODE_CHARS),
            fileName: active?.path,
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          const detail = await response.text().catch(() => "");
          throw new Error(detail || `HTTP ${response.status}`);
        }
        if (!response.body) {
          throw new Error("Сервер не отдал поток — проверь /api/mentor/chat");
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const { events, rest } = drainSse(buffer);
          buffer = rest;

          for (const event of events) {
            handleEvent(event.event, event.data);
          }
        }

        buffer += decoder.decode();
        if (buffer.trim()) {
          const tail = drainSse(`${buffer}\n\n`);
          for (const event of tail.events) {
            handleEvent(event.event, event.data);
          }
        }

        patchMessage(mentorId, (message) => ({ ...message, status: "done" }));
      } catch (cause) {
        const aborted = controller.signal.aborted;
        const detail = aborted
          ? "Поток остановлен."
          : cause instanceof Error
            ? cause.message
            : String(cause);

        if (!aborted) setError(detail);
        failure = aborted ? "Остановлено пользователем" : detail;
        patchMessage(mentorId, (message) => ({
          ...message,
          status: aborted ? "done" : "error",
          text: message.text || (aborted ? "" : detail),
        }));
      } finally {
        streamingRef.current = false;
        abortRef.current = null;
        setIsStreaming(false);

        // Ход наставника — в отчёт сессии: в задании агента нет, и преподаватель
        // должен видеть именно работу наставника (ответ, попытку, токены).
        const response = answer || failure || "";
        if (response.length > 0 || lastAttempt) {
          appendMentorTurn(sessionId, {
            request: text,
            response,
            usage: lastUsage,
            attempt: lastAttempt,
          });
        }
      }
    },
    [assignmentId, patchMessage, sessionId],
  );

  return { messages, isStreaming, error, totals, usageLog, attempt, budget, send, stop, reset };
}

export type MentorChatApi = ReturnType<typeof useMentorChat>;
