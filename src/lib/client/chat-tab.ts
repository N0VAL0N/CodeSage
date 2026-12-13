import type { ContourId } from "@/lib/core/profiles";

/** Два режима одной панели: сократический наставник и агент с инструментами. */
export type ChatTab = "mentor" | "agent";

/**
 * В dev-контурах панель открывается на агенте: именно он умеет менять файлы.
 * Учебные контуры начинают с наставника, который объясняет и задаёт вопросы.
 */
export function defaultChatTab(contour: ContourId): ChatTab {
  return contour === "dev_solo" || contour === "dev_team" ? "agent" : "mentor";
}
