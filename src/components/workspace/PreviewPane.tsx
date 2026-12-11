"use client";

import { Button } from "@/components/ui/button";

interface PreviewPaneProps {
  preview: string | null;
  isBuilding: boolean;
  onBuild: () => void;
}

/**
 * Предпросмотр собранного проекта в iframe.
 *
 * Сборка идёт в браузере (esbuild-wasm), поэтому ни один файл проекта не уходит
 * на сервер. Статус сборки объявляется через `role="status"` в шапке центральной
 * панели, а не строкой в логе.
 */
export function PreviewPane({ preview, isBuilding, onBuild }: PreviewPaneProps) {
  if (!preview) {
    return (
      <div className="flex min-h-[24rem] flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border/60 p-6 text-center">
        <p className="max-w-sm text-xs leading-5 text-muted-foreground">
          Предпросмотр ещё не собран. Точка входа — <span className="font-mono">src/main.tsx</span>{" "}
          или <span className="font-mono">src/App.tsx</span>, React подтягивается с esm.sh.
        </p>
        <Button size="sm" onClick={onBuild} disabled={isBuilding}>
          {isBuilding ? "Собираю…" : "Собрать и запустить"}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex min-h-[24rem] flex-1 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Предпросмотр</p>
        <button
          type="button"
          onClick={onBuild}
          disabled={isBuilding}
          className="text-[11px] text-muted-foreground underline-offset-4 hover:underline disabled:opacity-50"
        >
          {isBuilding ? "пересобираю…" : "пересобрать"}
        </button>
      </div>
      <iframe
        srcDoc={preview}
        title="Предпросмотр проекта"
        sandbox="allow-scripts"
        className="min-h-[22rem] w-full flex-1 rounded-2xl border border-border/60 bg-background"
      />
    </div>
  );
}
