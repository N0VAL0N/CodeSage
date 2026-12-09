"use client";

import { useSyncExternalStore } from "react";

import { ProjectImport } from "@/components/project/ProjectImport";
import { ProjectSessionView } from "@/components/project/ProjectSessionView";
import {
  getProjectSessionSnapshot,
  getServerProjectSessionSnapshot,
  saveProjectSession,
  subscribeProjectSession,
} from "@/lib/client/session-storage";

/**
 * Точка входа воркспейса: либо импорт проекта, либо активная сессия.
 * Сессия живёт в localStorage, поэтому переживает перезагрузку вкладки
 * (но не рестарт сервера — на сервере она в памяти процесса).
 */
export function ProjectWorkspace() {
  const session = useSyncExternalStore(
    subscribeProjectSession,
    getProjectSessionSnapshot,
    getServerProjectSessionSnapshot,
  );

  if (!session) {
    return <ProjectImport onSession={saveProjectSession} />;
  }

  return <ProjectSessionView key={session.sessionId} session={session} />;
}
