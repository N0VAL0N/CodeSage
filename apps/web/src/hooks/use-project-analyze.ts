"use client";

import { useCallback, useState } from "react";

import type { AnalyzeProjectResponse } from "@/types/api";
import type { ProjectSession } from "@/lib/client/session-storage";

interface UseProjectAnalyzeResult {
  isRunning: boolean;
  error: string | null;
  analyze: (files: Array<{ path: string; content: string }>, name: string, policyMd?: string) => Promise<ProjectSession | null>;
  clearError: () => void;
}

const BLOCK_MESSAGES: Record<string, string> = {
  pattern: "В комментариях или строках проекта найдены инструкции для модели (prompt injection). Проект не отправлен.",
  language_mismatch: "В TypeScript-проекте найден скриптовый файл (.py/.sh/.ps1). Такие файлы не обрабатываются.",
  script_like: "Найден исполняемый скрипт (шебанг или скриптовое расширение). Проект не отправлен.",
};

/** POST /api/project/analyze + сохранение сессии в localStorage. */
export function useProjectAnalyze(): UseProjectAnalyzeResult {
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);

  const analyze = useCallback(
    async (files: Array<{ path: string; content: string }>, name: string, policyMd?: string) => {
      setIsRunning(true);
      setError(null);

      try {
        const response = await fetch("/api/project/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ files, policyMd }),
        });

        const data = (await response.json()) as AnalyzeProjectResponse;

        if (!response.ok || !data.success) {
          if (data.blocked) {
            const reason = data.blockReason ?? "script_like";
            const message = BLOCK_MESSAGES[reason] ?? `Проект заблокирован: ${reason}`;
            const file = data.blockedFile ? ` Файл: ${data.blockedFile}.` : "";
            throw new Error(`${message}${file}`);
          }

          // Сервер говорит, почему анализ не дал результата (например, 422 —
          // не разобрался ни один файл): не подменяем это голым HTTP-кодом.
          if (data.error) {
            const example = data.failed?.[0];
            const detail = example ? ` Пример: ${example.path} — ${example.reason}` : "";
            throw new Error(`${data.error}.${detail}`);
          }

          throw new Error(`Анализ не удался (HTTP ${response.status})`);
        }

        if (!data.sessionId || !data.skeletonText) {
          throw new Error("Сервер не вернул сессию или скелет");
        }

        const totalBytes = files.reduce((total, file) => total + file.content.length, 0);
        const session: ProjectSession = {
          sessionId: data.sessionId,
          name,
          skeletonText: data.skeletonText,
          masks: data.masks ?? [],
          estimatedTokens: data.estimatedTokens ?? Math.ceil(data.skeletonText.length / 4),
          files: files.length,
          totalBytes,
          policyMd,
          createdAt: Date.now(),
        };

        return session;
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
        return null;
      } finally {
        setIsRunning(false);
      }
    },
    [],
  );

  return { isRunning, error, analyze, clearError };
}

export { BLOCK_MESSAGES };
