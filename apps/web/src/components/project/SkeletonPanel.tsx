"use client";

import { useState } from "react";

import type { MaskCategory, MaskResult } from "@/lib/core/types";
import { cn } from "@/lib/utils";

const CATEGORY_LABELS: Record<MaskCategory, string> = {
  env: "переменные окружения",
  api_key: "API-ключи",
  secret: "секреты и токены",
  db_connection: "строки подключения",
  pii: "персональные данные",
};

type Tab = "skeleton" | "masks" | "policy";

interface SkeletonPanelProps {
  skeletonText: string;
  masks: MaskResult[];
  policyMd?: string;
  estimatedTokens: number;
}

export function SkeletonPanel({ skeletonText, masks, policyMd, estimatedTokens }: SkeletonPanelProps) {
  const [tab, setTab] = useState<Tab>("skeleton");

  const items = masks.flatMap((mask) => mask.items);
  const blockedCount = masks.reduce((total, mask) => total + mask.blocked.length, 0);

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: "skeleton", label: "Скелет" },
    { id: "masks", label: `Маски (${items.length})` },
    { id: "policy", label: "Политика" },
  ];

  return (
    <section className="rounded-2xl border border-border/60">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
        <div className="flex gap-1">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "rounded-lg px-2.5 py-1 text-xs transition-colors",
                tab === item.id
                  ? "bg-muted font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="font-mono text-[11px] text-muted-foreground">
          ~{estimatedTokens} токенов · заблокировано {blockedCount}
        </p>
      </div>

      <div className="max-h-[28rem] overflow-auto p-4">
        {tab === "skeleton" ? (
          <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-muted-foreground">
            {skeletonText}
          </pre>
        ) : null}

        {tab === "masks" ? (
          items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Секретов не найдено — маскировать нечего.</p>
          ) : (
            <ul className="space-y-2">
              {items.map((item, index) => (
                <li
                  key={`${item.location}-${index}`}
                  className="rounded-xl border border-border/60 p-3 text-xs leading-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{CATEGORY_LABELS[item.category]}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {item.placeholder}
                    </span>
                  </div>
                  <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">
                    {item.location}
                  </p>
                  <p className="mt-1 font-mono text-[10px] text-muted-foreground/70">
                    sha256: {item.originalHash.slice(0, 16)}…
                  </p>
                </li>
              ))}
            </ul>
          )
        ) : null}

        {tab === "policy" ? (
          policyMd && policyMd.trim().length > 0 ? (
            <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-muted-foreground">
              {policyMd}
            </pre>
          ) : (
            <p className="text-sm text-muted-foreground">
              Политика не загружена. Она попадает в кэш-префикс первой — добавь её при импорте.
            </p>
          )
        ) : null}
      </div>
    </section>
  );
}
