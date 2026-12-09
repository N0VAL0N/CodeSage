import type { ContextPayload, Skeleton, PlanStep } from '../types';
import { buildCachePrefix } from './cache-prefix';

interface BuildContextParams {
  skeleton: Skeleton;
  skeletonText: string;
  policyMd?: string;
  currentStep: PlanStep | null;
  dynamicCode?: string; // диффы или фрагмент кода для текущего шага
}

/**
 * Собирает финальный payload для LLM.
 * Гарантирует, что cachePrefix всегда идёт первым.
 */
export function buildContext(params: BuildContextParams): ContextPayload {
  const cachePrefix = buildCachePrefix(params.skeletonText, params.policyMd);

  // Динамическая часть (меняется на каждом шаге)
  const dynamicParts: string[] = [];

  if (params.currentStep) {
    const step = params.currentStep;
    dynamicParts.push(`[STEP ${step.seq}] ${step.title}
Инструкция: ${step.instruction}`);
  }

  if (params.dynamicCode && params.dynamicCode.trim().length > 0) {
    dynamicParts.push(`=== TARGET CODE ===\n${params.dynamicCode.trim()}`);
  }

  const dynamicPart = dynamicParts.join('\n\n');

  // Грубая оценка токенов (1 токен ≈ 4 символа)
  const estimatedTokens = Math.ceil((cachePrefix.length + dynamicPart.length) / 4);

  return {
    cachePrefix,
    dynamicPart,
    estimatedTokens,
  };
}