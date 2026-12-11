import type { ContextPayload, Skeleton } from '../core/types';
import { buildContext } from '../core/context/builder';

/**
 * Минимум, чтобы восстановить сессию на другом инстансе (Vercel/serverless):
 * cachePrefix детерминированно собирается из skeletonText + policyMd,
 * поэтому кэш промпта продолжает попадать даже после пересоздания сессии.
 */
export interface SessionEnvelope {
  skeletonText: string;
  policyMd?: string;
}

export interface SessionData {
  id: string;
  payload: ContextPayload;
  skeleton: Skeleton;
  skeletonText: string;
  createdAt: number;
}

const EMPTY_SKELETON: Skeleton = { modules: [], totalFiles: 0, totalFunctions: 0 };

// Используем globalThis для сохранения в dev-режиме Next.js (HMR)
const globalForStore = globalThis as unknown as { sessions: Map<string, SessionData> };
const sessions = globalForStore.sessions || new Map<string, SessionData>();
if (process.env.NODE_ENV !== 'production') globalForStore.sessions = sessions;

export function createSession(
  id: string,
  payload: ContextPayload,
  skeleton: Skeleton,
  skeletonText: string
): SessionData {
  const session: SessionData = {
    id,
    payload,
    skeleton,
    skeletonText,
    createdAt: Date.now(),
  };
  sessions.set(id, session);
  return session;
}

export function getSession(id: string): SessionData | undefined {
  return sessions.get(id);
}

/**
 * Пересобирает сессию из клиентского конверта (skeletonText + policyMd).
 * Нужен, когда запрос попал в другой serverless-инстанс и Map пуст.
 */
export function restoreSession(id: string, envelope: SessionEnvelope): SessionData {
  const payload = buildContext({
    skeleton: EMPTY_SKELETON,
    skeletonText: envelope.skeletonText,
    policyMd: envelope.policyMd,
    currentStep: null,
  });

  return createSession(id, payload, EMPTY_SKELETON, envelope.skeletonText);
}

export function getOrRestoreSession(
  id: string,
  envelope?: SessionEnvelope | null
): SessionData | undefined {
  const existing = getSession(id);
  if (existing) return existing;

  const skeletonText = envelope?.skeletonText;
  if (typeof skeletonText !== 'string' || skeletonText.trim().length === 0) return undefined;

  return restoreSession(id, { skeletonText, policyMd: envelope?.policyMd });
}

export function deleteSession(id: string): void {
  sessions.delete(id);
}
