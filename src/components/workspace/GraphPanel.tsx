"use client";

import { useEffect, useMemo, useState } from "react";

import {
  buildCallGraph,
  buildDependencyGraph,
  type CodeGraph,
  type GraphNode,
} from "@/lib/ide/graph";
import { cn } from "@/lib/utils";

type GraphMode = "import" | "call";

interface GraphPanelProps {
  files: readonly string[];
  activePath: string;
  readFile: (path: string) => Promise<string>;
  onSelect: (path: string) => void;
}

interface PlacedNode extends GraphNode {
  x: number;
  y: number;
}

const VIEW_WIDTH = 600;
const VIEW_HEIGHT = 420;

function placeNodes(graph: CodeGraph): PlacedNode[] {
  const count = graph.nodes.length;
  const radius = count <= 2 ? 0 : Math.min(170, 70 + count * 9);
  const centerX = VIEW_WIDTH / 2;
  const centerY = VIEW_HEIGHT / 2;

  return graph.nodes.map((node, index) => {
    const angle = count === 0 ? 0 : (index / count) * Math.PI * 2 - Math.PI / 2;
    return {
      ...node,
      x: centerX + Math.cos(angle) * radius,
      y: centerY + Math.sin(angle) * radius,
    };
  });
}

function shortLabel(node: GraphNode): string {
  const label = node.kind === "file" ? (node.path.split("/").pop() ?? node.label) : node.label;
  return label.length > 16 ? `${label.slice(0, 14)}…` : label;
}

/**
 * Вкладка «Граф» в духе Graphify: детерминированный граф импортов или вызовов
 * без LLM. Узлы кликабельны, при наведении подсвечиваются связи; активный файл
 * выделен. Граф строится локально по VFS и в сеть ничего не отправляет.
 */
export function GraphPanel({ files, activePath, readFile, onSelect }: GraphPanelProps) {
  const [mode, setMode] = useState<GraphMode>("import");
  const [graph, setGraph] = useState<CodeGraph>({ nodes: [], edges: [] });
  const [loading, setLoading] = useState(true);
  const [hovered, setHovered] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void Promise.all(files.map(async (path) => ({ path, content: await readFile(path) })))
      .then((entries) => {
        if (cancelled) return;
        setGraph(mode === "import" ? buildDependencyGraph(entries) : buildCallGraph(entries));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [files, mode, readFile]);

  const placed = useMemo(() => placeNodes(graph), [graph]);
  const positions = useMemo(
    () => new Map(placed.map((node) => [node.id, node])),
    [placed],
  );

  const connected = useMemo(() => {
    if (!hovered) return null;
    const set = new Set<string>([hovered]);
    for (const edge of graph.edges) {
      if (edge.from === hovered) set.add(edge.to);
      if (edge.to === hovered) set.add(edge.from);
    }
    return set;
  }, [graph.edges, hovered]);

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-2xl border border-border/60">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
        <h2 className="text-sm font-medium">Граф</h2>
        <div className="flex items-center gap-1 rounded-lg border border-border/60 p-0.5">
          {(["import", "call"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                if (value === mode) return;
                setLoading(true);
                setMode(value);
              }}
              aria-pressed={mode === value}
              className={cn(
                "rounded-md px-2 py-0.5 text-[10px] transition-colors",
                mode === value
                  ? "bg-foreground font-medium text-background"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {value === "import" ? "Импорты" : "Вызовы"}
            </button>
          ))}
        </div>
      </div>

      <p className="border-b border-border/60 px-3 py-1.5 text-[10px] leading-4 text-muted-foreground">
        {loading
          ? "Строю граф по файлам песочницы…"
          : `${graph.nodes.length} узлов · ${graph.edges.length} связей · клик открывает файл`}
      </p>

      <div className="min-h-0 flex-1 overflow-auto p-2">
        {!loading && graph.nodes.length === 0 ? (
          <p className="p-4 text-center text-xs leading-5 text-muted-foreground">
            {mode === "import"
              ? "Импортов между файлами пока нет."
              : "Связанных функций не найдено: граф вызовов уверенно строится для JS/TS и Python."}
          </p>
        ) : (
          <svg
            viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
            role="img"
            aria-label="Граф зависимостей проекта"
            className="h-auto w-full min-w-[360px]"
          >
            <g>
              {graph.edges.map((edge) => {
                const from = positions.get(edge.from);
                const to = positions.get(edge.to);
                if (!from || !to) return null;
                const highlighted =
                  !connected || (connected.has(edge.from) && connected.has(edge.to));
                return (
                  <line
                    key={`${edge.from}-${edge.to}`}
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    stroke="currentColor"
                    strokeWidth={highlighted ? 1.4 : 0.6}
                    className={cn(
                      "text-border transition-opacity",
                      highlighted ? "opacity-80" : "opacity-20",
                    )}
                  />
                );
              })}
            </g>
            <g>
              {placed.map((node) => {
                const active = node.kind === "file" && node.path === activePath;
                const highlighted = !connected || connected.has(node.id);
                const clickable = node.kind === "file";
                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x} ${node.y})`}
                    className={cn(
                      "transition-opacity",
                      highlighted ? "opacity-100" : "opacity-30",
                      clickable && "cursor-pointer",
                    )}
                    onMouseEnter={() => setHovered(node.id)}
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => {
                      if (clickable) onSelect(node.path);
                    }}
                  >
                    <title>{node.kind === "file" ? node.path : `${node.path} · ${node.label}`}</title>
                    <circle
                      r={node.kind === "file" ? (active ? 8 : 6) : 4.5}
                      className={cn(
                        "text-muted-foreground transition-colors",
                        active ? "text-foreground" : "hover:text-foreground",
                      )}
                      fill="currentColor"
                      stroke={active ? "currentColor" : "none"}
                      strokeWidth={active ? 2 : 0}
                    />
                    <text
                      y={node.kind === "file" ? 19 : 15}
                      textAnchor="middle"
                      className="fill-current text-[9px] text-foreground"
                    >
                      {shortLabel(node)}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        )}
      </div>
    </section>
  );
}

