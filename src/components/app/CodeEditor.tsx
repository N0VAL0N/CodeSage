"use client";

import { useId } from "react";

type CodeEditorProps = {
  fileName: string;
  value: string;
  onChange: (value: string) => void;
  /** Мобильный режим: код можно читать, но не править. */
  readOnly?: boolean;
};

export function CodeEditor({ fileName, value, onChange, readOnly = false }: CodeEditorProps) {
  const id = useId();
  const lineNumbers = Array.from(
    { length: value.split("\n").length },
    (_, index) => index + 1,
  ).join("\n");

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (readOnly || event.key !== "Tab") {
      return;
    }

    event.preventDefault();
    const target = event.currentTarget;
    const { selectionStart, selectionEnd } = target;
    const next = `${value.slice(0, selectionStart)}  ${value.slice(selectionEnd)}`;
    onChange(next);

    requestAnimationFrame(() => {
      target.selectionStart = selectionStart + 2;
      target.selectionEnd = selectionStart + 2;
    });
  };

  return (
    <div className="flex min-h-[22rem] flex-1 flex-col overflow-hidden rounded-2xl border border-border/60">
      <div className="flex items-center justify-between gap-4 border-b border-border/60 bg-muted/40 px-4 py-2">
        <p className="min-w-0 truncate font-mono text-xs">{fileName}</p>
        <p className="shrink-0 text-xs text-muted-foreground">
          {readOnly ? "только чтение" : "Tab — 2 пробела"}
        </p>
      </div>
      <div className="flex flex-1 overflow-x-auto bg-background">
        <pre
          aria-hidden
          className="select-none border-r border-border/40 px-3 py-4 text-right font-mono text-xs leading-6 text-muted-foreground"
        >
          {lineNumbers}
        </pre>
        <label htmlFor={id} className="sr-only">
          Код задачи
        </label>
        <textarea
          id={id}
          value={value}
          readOnly={readOnly}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          className="min-h-[22rem] flex-1 resize-none bg-transparent px-4 py-4 font-mono text-xs leading-6 outline-none"
        />
      </div>
    </div>
  );
}
