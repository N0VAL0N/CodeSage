"use client";

import type { ChatTab } from "@/lib/client/chat-tab";
import { cn } from "@/lib/utils";

const TABS: ReadonlyArray<{ id: ChatTab; label: string }> = [
  { id: "mentor", label: "Наставник" },
  { id: "agent", label: "Агент" },
];

interface ChatTabsProps {
  active: ChatTab;
  onChange: (next: ChatTab) => void;
  /** Короткая метка справа от названия: счётчик сообщений или правок. */
  mentorBadge?: string | null;
  agentBadge?: string | null;
  /** В учебном режиме и режиме задания вкладки «Агент» не существует. */
  allowAgent?: boolean;
}

/** Два режима одной панели: сократический наставник и агент с инструментами. */
export function ChatTabs({
  active,
  onChange,
  mentorBadge,
  agentBadge,
  allowAgent = true,
}: ChatTabsProps) {
  const tabs = allowAgent ? TABS : TABS.filter((tab) => tab.id !== "agent");

  return (
    <div
      role="tablist"
      aria-label="Режим панели"
      className="flex items-center gap-1 rounded-xl border border-border/60 p-1"
    >
      {tabs.map((tab) => {
        const badge = tab.id === "mentor" ? mentorBadge : agentBadge;
        const isActive = active === tab.id;

        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={cn(
              "flex-1 rounded-lg px-3 py-1.5 text-xs transition-colors",
              isActive
                ? "bg-foreground font-medium text-background"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
            {badge ? <span className="ml-1.5 font-mono text-[10px] opacity-70">{badge}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
