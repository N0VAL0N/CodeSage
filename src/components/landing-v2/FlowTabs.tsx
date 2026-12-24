"use client";

import Image from "next/image";
import { useState } from "react";
import { flows } from "@/lib/landing-v2/content";

type FlowKey = keyof typeof flows;

export default function FlowTabs() {
  const [tab, setTab] = useState<FlowKey>("dev");
  const f = flows[tab];

  return (
    <div>
      <div className="inline-flex rounded-xl border border-lp-line bg-lp-panel p-1">
        {(Object.keys(flows) as FlowKey[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              tab === k ? "bg-lp-brand text-white" : "text-lp-muted hover:text-lp-fg"
            }`}
          >
            {flows[k].label}
          </button>
        ))}
      </div>

      <div
        key={tab}
        className="mt-8 grid animate-in fade-in slide-in-from-bottom-3 items-center gap-8 duration-300 md:grid-cols-2"
      >
        <Image
          src={f.img}
          alt={f.label}
          width={1100}
          height={800}
          className="rounded-2xl"
        />
        <ol className="space-y-4">
          {f.steps.map(([n, t, d]) => (
            <li key={n} className="flex gap-4">
              <span className="pt-1 font-mono text-xs text-lp-brand-glow">{n}</span>
              <div>
                <p className="font-semibold">{t}</p>
                <p className="text-sm text-lp-muted">{d}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
