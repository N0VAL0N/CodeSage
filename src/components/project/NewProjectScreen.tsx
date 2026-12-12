"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback } from "react";

import { ProjectImport } from "@/components/project/ProjectImport";
import { saveProjectRecord, touchProject } from "@/lib/client/projects";
import { saveProjectSession, type ProjectSession } from "@/lib/client/session-storage";

/**
 * Импорт нового проекта с отдельного маршрута `/project/new`.
 *
 * Нужен, когда в воркспейсе уже открыт проект: `/project` показывает активную
 * сессию, а «загрузить ещё один» — это явное действие. После анализа проект
 * становится активным и попадает в список.
 */
export function NewProjectScreen() {
  const router = useRouter();

  const handleSession = useCallback(
    (session: ProjectSession) => {
      saveProjectSession(session);
      saveProjectRecord(session);
      touchProject(session.sessionId);
      router.push("/project");
    },
    [router],
  );

  return (
    <div className="mx-auto w-full max-w-3xl">
      <Link
        href="/projects"
        className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
      >
        ← Все проекты
      </Link>
      <div className="mt-4">
        <ProjectImport onSession={handleSession} />
      </div>
    </div>
  );
}
