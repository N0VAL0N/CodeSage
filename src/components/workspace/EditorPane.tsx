"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { CodeEditor } from "@/components/app/CodeEditor";
import type { IdeEngineApi } from "@/hooks/use-ide-engine";
import { setActiveCode } from "@/lib/client/editor-state";

/** Задержка снимка: писать полпроекта в localStorage на каждое нажатие клавиши незачем. */
const PERSIST_DELAY_MS = 800;

interface EditorPaneProps {
  ide: IdeEngineApi;
  activePath: string;
  isBooting: boolean;
  /** На телефоне редактор только для чтения — об этом честно написано в панели. */
  readOnly: boolean;
}

/**
 * Редактор активного файла виртуальной ФС.
 *
 * Текст приходит из движка и туда же уходит; снимок в localStorage — по дебаунсу.
 * `revision` из движка сообщает, что файл изменился не нами (например, применён
 * диффом агента), и тогда буфер перечитывается.
 */
export function EditorPane({ ide, activePath, isBooting, readOnly }: EditorPaneProps) {
  const { readFile, writeFile, persist, refreshGit, revision } = ide;

  const [draft, setDraft] = useState("");
  const draftRef = useRef("");
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!activePath) return;

    let cancelled = false;
    void readFile(activePath).then((content) => {
      if (cancelled) return;

      // Наставник берёт этот снимок в динамическую часть промпта.
      setActiveCode({ path: activePath, content });

      // Свои же правки возвращаются из ФС теми же байтами: не сбиваем курсор.
      if (content === draftRef.current) return;

      draftRef.current = content;
      setDraft(content);
    });

    return () => {
      cancelled = true;
    };
  }, [activePath, readFile, revision]);

  const schedulePersist = useCallback(() => {
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    persistTimerRef.current = setTimeout(() => {
      persistTimerRef.current = null;
      persist("правки в редакторе");
      // Панель «История» должна видеть правки без ручного «обновить».
      void refreshGit();
    }, PERSIST_DELAY_MS);
  }, [persist, refreshGit]);

  const handleChange = useCallback(
    (value: string) => {
      if (readOnly || !activePath) return;

      draftRef.current = value;
      setDraft(value);
      setActiveCode({ path: activePath, content: value });
      void writeFile(activePath, value);
      schedulePersist();
    },
    [activePath, readOnly, schedulePersist, writeFile],
  );

  if (isBooting) {
    return (
      <div
        aria-hidden
        className="flex min-h-[24rem] flex-1 flex-col gap-2 rounded-2xl border border-border/60 p-4"
      >
        {Array.from({ length: 10 }, (_, index) => (
          <div
            key={index}
            className="h-3 animate-pulse rounded bg-muted"
            style={{ width: `${85 - (index % 4) * 12}%` }}
          />
        ))}
      </div>
    );
  }

  if (!activePath) {
    return (
      <div className="flex min-h-[24rem] flex-1 items-center justify-center rounded-2xl border border-dashed border-border/60 p-6 text-center text-xs leading-5 text-muted-foreground">
        Файл не выбран. Открой папку проекта или выбери файл в панели слева.
      </div>
    );
  }

  return (
    <div className="flex min-h-[24rem] flex-1 flex-col">
      <CodeEditor
        fileName={activePath}
        value={draft}
        onChange={handleChange}
        readOnly={readOnly}
      />
      {readOnly ? (
        <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
          На телефоне редактор доступен только для чтения: открывай проект на ноутбуке, чтобы
          править код руками. Агент и наставник работают и здесь.
        </p>
      ) : null}
    </div>
  );
}
