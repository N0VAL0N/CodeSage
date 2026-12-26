import { isSupportedPath } from "@/lib/core/paths";
import type { AnalyzeProjectResponse } from "@/types/api";

export interface SkeletonFile {
  path: string;
  content: string;
}

export interface RefreshSkeletonInput {
  sessionId: string;
  files: readonly string[];
  readFile: (path: string) => Promise<string>;
  policyMd?: string;
  signal?: AbortSignal;
}

/**
 * Собирает актуальный скелет из файлов песочницы и обновляет серверную сессию.
 *
 * Возвращает `null`, если анализ не удался: агент не должен падать из-за
 * недоступного парсера, он просто останется на скелете сессии.
 */
export async function refreshProjectSkeleton(input: RefreshSkeletonInput): Promise<string | null> {
  const paths = input.files.filter(isSupportedPath);
  if (paths.length === 0) return null;

  const files: SkeletonFile[] = await Promise.all(
    paths.map(async (path) => ({ path, content: await input.readFile(path) })),
  );

  const response = await fetch("/api/project/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionId: input.sessionId,
      files,
      ...(input.policyMd ? { policyMd: input.policyMd } : {}),
    }),
    signal: input.signal,
  });

  if (!response.ok) return null;

  const data = (await response.json()) as AnalyzeProjectResponse;
  return data.success && data.skeletonText ? data.skeletonText : null;
}
