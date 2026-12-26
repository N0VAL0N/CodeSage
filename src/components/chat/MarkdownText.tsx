"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";

import {
  parseInline,
  parseMarkdown,
  type MarkdownAlign,
  type MarkdownInline,
} from "@/lib/client/markdown";
import { cn } from "@/lib/utils";

function renderInline(nodes: readonly MarkdownInline[]): ReactNode {
  return nodes.map((node, index) => {
    if (node.type === "text") return <span key={index}>{node.text}</span>;
    if (node.type === "code") {
      return (
        <code
          key={index}
          className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] text-foreground"
        >
          {node.text}
        </code>
      );
    }
    if (node.type === "strong") {
      return (
        <strong key={index} className="font-semibold text-foreground">
          {renderInline(node.children)}
        </strong>
      );
    }
    if (node.type === "em") {
      return (
        <em key={index} className="italic">
          {renderInline(node.children)}
        </em>
      );
    }

    return (
      <a
        key={index}
        href={node.href}
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-2 hover:text-foreground"
      >
        {renderInline(node.children)}
      </a>
    );
  });
}

interface MarkdownTextProps {
  text: string;
  className?: string;
}

function alignClass(align: MarkdownAlign): string {
  if (align === "center") return "text-center";
  if (align === "right") return "text-right";
  return "text-left";
}

/** Кнопка копирования кода: ответ агента часто содержит команды и сниппеты. */
function CopyCodeButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const copy = async () => {
    if (!navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Буфер обмена недоступен (http или запрет) — оставляем кнопку без ошибки.
    }
  };

  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={copied ? "Код скопирован" : "Скопировать код"}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      {copied ? (
        <Check className="size-3 text-success" aria-hidden="true" />
      ) : (
        <Copy className="size-3" aria-hidden="true" />
      )}
      <span>{copied ? "Скопировано" : "Копировать"}</span>
    </button>
  );
}

function TableBlock({
  headers,
  rows,
  align,
}: {
  headers: string[];
  rows: string[][];
  align: MarkdownAlign[];
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border/60">
      <table className="w-full border-collapse text-xs leading-5">
        <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
          <tr>
            {headers.map((header, headerIndex) => (
              <th
                key={headerIndex}
                scope="col"
                className={cn("whitespace-nowrap px-3 py-2 font-medium", alignClass(align[headerIndex] ?? null))}
              >
                {renderInline(parseInline(header))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-t border-border/50 odd:bg-background/40">
              {row.map((cell, cellIndex) => (
                <td
                  key={cellIndex}
                  className={cn("px-3 py-2 align-top", alignClass(align[cellIndex] ?? null))}
                >
                  {renderInline(parseInline(cell))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Ответ модели как форматированный текст. HTML из ответа не исполняется:
 * парсер возвращает только данные, а React экранирует строки сам.
 */
export function MarkdownText({ text, className }: MarkdownTextProps) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);

  return (
    <div className={cn("space-y-2 break-words", className)}>
      {blocks.map((block, index) => {
        if (block.type === "code") {
          return (
            <div key={index} className="overflow-hidden rounded-xl border border-border/60">
              <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/40 px-3 py-1">
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                  {block.language ?? "код"}
                </span>
                <CopyCodeButton code={block.code} />
              </div>
              <pre className="overflow-x-auto bg-muted/25 p-3 font-mono text-[12px] leading-5">
                <code>{block.code}</code>
              </pre>
            </div>
          );
        }

        if (block.type === "table") {
          return <TableBlock key={index} headers={block.headers} rows={block.rows} align={block.align} />;
        }

        if (block.type === "heading") {
          const headingClass =
            block.level <= 2 ? "text-base font-semibold" : "text-sm font-semibold";
          return block.level <= 2 ? (
            <h3 key={index} className={headingClass}>
              {renderInline(parseInline(block.text))}
            </h3>
          ) : (
            <h4 key={index} className={headingClass}>
              {renderInline(parseInline(block.text))}
            </h4>
          );
        }

        if (block.type === "list") {
          const listClass = "space-y-1 pl-5";
          const item = (entry: string, itemIndex: number) => (
            <li key={itemIndex} className="whitespace-pre-wrap pl-0.5">
              {renderInline(parseInline(entry))}
            </li>
          );

          return block.ordered ? (
            <ol key={index} className={cn(listClass, "list-decimal")}>
              {block.items.map(item)}
            </ol>
          ) : (
            <ul key={index} className={cn(listClass, "list-disc")}>
              {block.items.map(item)}
            </ul>
          );
        }

        if (block.type === "quote") {
          return (
            <blockquote
              key={index}
              className="whitespace-pre-wrap border-l-2 border-border pl-3 text-muted-foreground"
            >
              {renderInline(parseInline(block.text))}
            </blockquote>
          );
        }

        return (
          <p key={index} className="whitespace-pre-wrap leading-6">
            {renderInline(parseInline(block.text))}
          </p>
        );
      })}
    </div>
  );
}
