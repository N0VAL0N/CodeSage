"use client";

import { useCallback, useState, type FormEvent } from "react";
import { Check, ChevronDown, GitBranch, Plus, X } from "lucide-react";

import { EditorPane, type EditorReveal } from "@/components/workspace/EditorPane";
import { FileTreePane } from "@/components/workspace/FileTreePane";
import type { IdeEngineApi } from "@/hooks/use-ide-engine";
import { cn } from "@/lib/utils";

interface MinimalEditorDockProps {
  ide: IdeEngineApi;
  activePath: string;
  isBooting: boolean;
  readOnly: boolean;
  onSelectFile: (path: string) => void;
  onReveal?: (path: string, line: number) => void;
  reveal?: EditorReveal | null;
  onOpenProjectSearch?: () => void;
  onCreateFile?: (path: string) => void | Promise<unknown>;
  onRenameFile?: (from: string, to: string) => void | Promise<unknown>;
  onDeleteFile?: (path: string) => void | Promise<unknown>;
  onOpenPalette: () => void;
  onClose: () => void;
}

/**
 * Редактор минималистичного воркспейса: открывается слева на том же экране,
 * без перехода в полный режим. Внутри — файлы (или компактный выбор файла на
 * узких экранах), ветки git и сам редактор активного файла.
 */
export function MinimalEditorDock({
  ide,
  activePath,
  isBooting,
  readOnly,
  onSelectFile,
  onReveal,
  reveal,
  onOpenProjectSearch,
  onCreateFile,
  onRenameFile,
  onDeleteFile,
  onOpenPalette,
  onClose,
}: MinimalEditorDockProps) {
  const { files, branchInfo, createBranch, switchBranch, openFolder } = ide;
  const currentBranch = branchInfo.current;
  const [branchName, setBranchName] = useState("");
  const [branchMessage, setBranchMessage] = useState<string | null>(null);
  const [branchBusy, setBranchBusy] = useState(false);

  const handleSwitchBranch = useCallback(
    async (name: string) => {
      if (name === currentBranch || branchBusy) return;
      setBranchBusy(true);
      const result = await switchBranch(name);
      setBranchMessage(result.output);
      setBranchBusy(false);
    },
    [branchBusy, currentBranch, switchBranch],
  );

  const handleCreateBranch = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const name = branchName.trim();
      if (!name || branchBusy) return;
      setBranchBusy(true);
      const result = await createBranch(name);
      setBranchMessage(result.output);
      if (result.exitCode === 0) setBranchName("");
      setBranchBusy(false);
    },
    [branchBusy, branchName, createBranch],
  );

  return (
    <section
      aria-label="Редактор"
      className="flex min-h-0 w-full flex-1 flex-col border-border/60 bg-background lg:w-[42%] lg:flex-none lg:border-r"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2">
        <h2 className="text-sm font-medium">Редактор</h2>
        <details className="relative ml-auto">
          <summary className="flex cursor-pointer list-none items-center gap-1 rounded-lg border border-border/60 px-2 py-1 font-mono text-[11px] text-muted-foreground transition-colors hover:text-foreground">
            <GitBranch className="size-3.5" aria-hidden="true" />
            <span className="max-w-32 truncate">{branchInfo.current}</span>
            <ChevronDown className="size-3" aria-hidden="true" />
          </summary>
          <div className="absolute right-0 top-full z-50 mt-1 w-64 rounded-xl border border-border/60 bg-background p-2 shadow-lg">
            <p className="px-1 text-[10px] uppercase tracking-wide text-muted-foreground">Ветки</p>
            <ul className="mt-1 space-y-0.5">
              {branchInfo.branches.map((branch) => {
                const active = branch === branchInfo.current;
                return (
                  <li key={branch}>
                    <button
                      type="button"
                      disabled={branchBusy || active}
                      onClick={() => void handleSwitchBranch(branch)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left font-mono text-[11px] transition-colors",
                        active
                          ? "text-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      <span className="truncate">{branch}</span>
                      {active ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>

            <form
              onSubmit={(event) => void handleCreateBranch(event)}
              className="mt-2 border-t border-border/60 pt-2"
            >
              <label htmlFor="minimal-new-branch" className="px-1 text-[10px] text-muted-foreground">
                Новая ветка от HEAD
              </label>
              <div className="mt-1 flex items-center gap-1.5">
                <input
                  id="minimal-new-branch"
                  value={branchName}
                  onChange={(event) => setBranchName(event.target.value)}
                  placeholder="feature/..."
                  spellCheck={false}
                  className="min-w-0 flex-1 rounded-lg border border-border/60 bg-background px-2 py-1 font-mono text-[11px] outline-none focus-visible:border-ring"
                />
                <button
                  type="submit"
                  disabled={branchBusy || branchName.trim().length === 0}
                  aria-label="Создать ветку"
                  title="Создать ветку"
                  className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/60 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </form>

            {branchMessage ? (
              <p role="status" className="mt-2 px-1 text-[10px] leading-4 text-muted-foreground">
                {branchMessage}
              </p>
            ) : null}
          </div>
        </details>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть редактор"
          title="Закрыть редактор"
          className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <div className="border-b border-border/60 p-2 md:hidden">
        <label htmlFor="minimal-editor-file" className="sr-only">
          Активный файл
        </label>
        <select
          id="minimal-editor-file"
          value={activePath}
          onChange={(event) => onSelectFile(event.target.value)}
          className="w-full rounded-lg border border-border/60 bg-background px-2 py-1.5 font-mono text-[11px] outline-none focus-visible:border-ring"
        >
          {files.length === 0 ? <option value="">Файлов нет</option> : null}
          {files.map((path) => (
            <option key={path} value={path}>
              {path}
            </option>
          ))}
        </select>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="hidden w-48 shrink-0 flex-col overflow-hidden border-r border-border/60 p-2 md:flex">
          <FileTreePane
            files={files}
            activePath={activePath}
            changes={ide.changes}
            isBooting={isBooting}
            onSelect={onSelectFile}
            onOpenFolder={() => void openFolder()}
            onOpenPalette={onOpenPalette}
            onCreateFile={onCreateFile}
            onRenameFile={onRenameFile}
            onDeleteFile={onDeleteFile}
          />
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto p-2">
          <EditorPane
            ide={ide}
            activePath={activePath}
            isBooting={isBooting}
            readOnly={readOnly}
            onSelectFile={onSelectFile}
            onReveal={onReveal}
            reveal={reveal}
            onOpenProjectSearch={onOpenProjectSearch}
          />
        </div>
      </div>
    </section>
  );
}
