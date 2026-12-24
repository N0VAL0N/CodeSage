"use client";

import { useState } from "react";

export default function Faq({ items }: { items: [string, string][] }) {
  const [open, setOpen] = useState<number | null>(null);

  return (
    <div className="divide-y divide-lp-line border-y border-lp-line">
      {items.map(([q, a], i) => (
        <div key={q}>
          <button
            type="button"
            onClick={() => setOpen(open === i ? null : i)}
            className="flex w-full items-center justify-between py-4 text-left text-sm font-medium hover:text-lp-brand-glow"
          >
            {q}
            <span className="text-lp-muted">{open === i ? "−" : "+"}</span>
          </button>
          {open === i && (
            <p className="animate-in fade-in slide-in-from-top-1 pb-4 text-sm leading-relaxed text-lp-muted duration-200">
              {a}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
