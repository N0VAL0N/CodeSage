import type { MaskResult, PlanStep } from '../lib/core/types';

// ==========================================
// 0. Конверт сессии
// ==========================================
/**
 * Данные, которые клиент возвращает на сервер вместе с sessionId.
 * Нужны, чтобы восстановить сессию, если запрос попал в другой
 * serverless-инстанс (Vercel). cachePrefix собирается из них детерминированно,
 * поэтому кэш промпта не инвалидируется.
 */
export interface ProjectEnvelope {
  skeletonText: string;
  policyMd?: string;
}

// ==========================================
// 1. Анализ проекта (/api/project/analyze)
// ==========================================
export interface AnalyzeProjectRequest {
  files: Array<{ path: string; content: string }>;
  policyMd?: string;
}

export interface AnalyzeProjectResponse {
  success: boolean;
  blocked: boolean;
  blockReason?: string;
  /** Файл, который заблокировал проект (для диагностики). */
  blockedFile?: string;
  skeletonText?: string;
  masks?: MaskResult[];
  estimatedTokens?: number;
  sessionId?: string; // Уникальный ID сессии для дальнейшей работы
}

// ==========================================
// 2. Чат с наставником (/api/mentor/chat)
// ==========================================
export interface MentorChatRequest {
  sessionId: string;
  message: string;
  stepId?: string; // ID текущего шага (если есть)
  project?: ProjectEnvelope; // восстановление сессии на другом инстансе
}

// Формат SSE-событий, которые будет отдавать сервер:
// event: message -> data: { "text": "Привет, как дела?" }
// event: usage   -> data: { "promptTokens": 100, "cacheHitTokens": 50, ... }
// event: done    -> data: {}

// ==========================================
// 3. Управление планом (/api/plan/next)
// ==========================================
export interface PlanNextRequest {
  sessionId: string;
  project?: ProjectEnvelope; // восстановление сессии на другом инстансе
  doneSeqs?: number[]; // какие шаги клиент уже закрыл (если сессия пересоздана)
}

export interface PlanNextResponse {
  nextStep: PlanStep | null;
  progress: {
    current: number;
    total: number;
  };
}