"use client";

import { useCallback, useSyncExternalStore } from "react";

import { ProjectImport } from "@/components/project/ProjectImport";
import { ProjectSessionView } from "@/components/project/ProjectSessionView";
import { saveProjectRecord } from "@/lib/client/projects";
import {
  getProjectSessionSnapshot,
  getServerProjectSessionSnapshot,
  saveProjectSession,
  subscribeProjectSession,
  type ProjectSession,
} from "@/lib/client/session-storage";

/**
 * Точка входа воркспейса: либо импорт проекта, либо активная сессия.
 * Сессия живёт в localStorage, поэтому переживает перезагрузку вкладки
 * (но не рестарт сервера — на сервере она в памяти процесса).
 *
 * Каждый импорт попадает в список проектов (`src/lib/client/projects.ts`):
 * главная страница показывает его без обращения к серверу.
 */
export function ProjectWorkspace() {
  const session = useSyncExternalStore(
    subscribeProjectSession,
    getProjectSessionSnapshot,
    getServerProjectSessionSnapshot,
  );

  const handleSession = useCallback((next: ProjectSession) => {
    saveProjectSession(next);
    saveProjectRecord(next);
  }, []);

  if (!session) {
    return <ProjectImport onSession={handleSession} />;
  }

  return <ProjectSessionView key={session.sessionId} session={session} />;
}
