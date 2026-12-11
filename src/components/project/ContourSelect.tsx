"use client";

import { CONTOURS, getProfile, type ContourId } from "@/lib/core/profiles";

interface ContourSelectProps {
  value: ContourId;
  onChange: (next: ContourId) => void;
}

/**
 * Контур в шапке воркспейса. Набор инструментов всё равно фильтрует сервер:
 * клиентский выбор — это запрос, а не разрешение.
 */
export function ContourSelect({ value, onChange }: ContourSelectProps) {
  const profile = getProfile(value);

  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">контур</span>
      <select
        value={profile.id}
        onChange={(event) => {
          const next = CONTOURS.find((item) => item.id === event.target.value);
          if (next) onChange(next.id);
        }}
        title={profile.disabledNote}
        className="rounded-lg border border-border/60 bg-background px-2 py-1.5 text-xs text-foreground outline-none focus-visible:border-ring"
      >
        {CONTOURS.map((item) => (
          <option key={item.id} value={item.id}>
            {item.title}
          </option>
        ))}
      </select>
      <span className="max-w-[18rem] text-[10px] leading-4 text-muted-foreground">
        {profile.disabledNote}
      </span>
    </label>
  );
}
