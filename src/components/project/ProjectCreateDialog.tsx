"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  PROJECT_TEMPLATES,
  buildTemplateProject,
  normalizeProjectName,
  type ProjectTemplateId,
} from "@/lib/client/project-templates";
import { filesLabel } from "@/lib/client/plural";
import { cn } from "@/lib/utils";

interface ProjectCreateDialogProps {
  open: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onCreate: (id: ProjectTemplateId, name: string) => Promise<void>;
}

/**
 * Инициализация проекта с нуля: имя и шаблон. Модалка не ходит на сервер —
 * файлы собираются локально и проходят тот же анализ, что импортированная папка.
 */
export function ProjectCreateDialog({
  open,
  busy,
  error,
  onClose,
  onCreate,
}: ProjectCreateDialogProps) {
  const [name, setName] = useState("Мой проект");
  const [template, setTemplate] = useState<ProjectTemplateId>("react-ts");

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose, open]);

  const submit = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      if (busy) return;
      void onCreate(template, normalizeProjectName(name));
    },
    [busy, name, onCreate, template],
  );

  if (!open) return null;

  const preview = buildTemplateProject(template, name);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-project-title"
        className="w-full max-w-xl rounded-2xl border border-border/60 bg-background p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Новый проект</p>
            <h2 id="create-project-title" className="mt-1 text-xl font-semibold tracking-tight">
              Создать с нуля
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-40"
          >
            закрыть
          </button>
        </div>

        <form onSubmit={submit} className="mt-4 space-y-4">
          <label className="block">
            <span className="text-xs font-medium">Название</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoFocus
              maxLength={60}
              className="mt-1 w-full rounded-xl border border-border/60 bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring"
              placeholder="Мой проект"
            />
          </label>

          <fieldset>
            <legend className="text-xs font-medium">Шаблон</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {PROJECT_TEMPLATES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={template === item.id}
                  onClick={() => setTemplate(item.id)}
                  className={cn(
                    "rounded-xl border p-3 text-left transition-colors",
                    template === item.id
                      ? "border-foreground bg-muted/50"
                      : "border-border/60 hover:border-border",
                  )}
                >
                  <span className="block text-xs font-medium">{item.title}</span>
                  <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">
                    {item.description}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>

          <details className="rounded-xl border border-border/60 p-3">
            <summary className="cursor-pointer text-xs font-medium">
              Что попадёт в проект · {filesLabel(preview.files.length)}
            </summary>
            <ul className="mt-2 space-y-1 font-mono text-[10px] leading-4 text-muted-foreground">
              {preview.files.map((file) => (
                <li key={file.path}>{file.path}</li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
              Стартовые файлы сразу станут первым git-чекпоинтом: откат будет доступен
              из панели «История».
            </p>
          </details>

          {error ? (
            <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs leading-5 text-destructive">
              {error}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Отмена
            </Button>
            <Button type="submit" disabled={busy || name.trim().length === 0}>
              {busy ? "Создаю…" : "Создать проект"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
