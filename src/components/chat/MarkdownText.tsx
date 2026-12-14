"use client";

import { useMemo, type ReactNode } from "react";

import {
  parseInline,
  parseMarkdown,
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
              {block.language ? (
                <div className="border-b border-border/60 bg-muted/40 px-3 py-1 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                  {block.language}
                </div>
              ) : null}
              <pre className="overflow-x-auto bg-muted/25 p-3 font-mono text-[12px] leading-5">
                <code>{block.code}</code>
              </pre>
            </div>
          );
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
