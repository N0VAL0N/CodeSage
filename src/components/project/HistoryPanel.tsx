"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { changesLabel, commitsLabel, filesLabel } from "@/lib/client/plural";
import type { GitCommitInfo, GitFileStatus } from "@/lib/ide/engine";

const STATE_MARK: Record<GitFileStatus["state"], string> = {
  added: "A",
  modified: "M",
  deleted: "D",
};

interface HistoryPanelProps {
  changes: GitFileStatus[];
  commits: GitCommitInfo[];
  onCheckpoint: (message: string) => Promise<{ exitCode: number; output: string }>;
  onRollback: (oid: string) => Promise<{ exitCode: number; output: string }>;
  onRefresh: () => Promise<void>;
}

/**
 * История песочницы: настоящий git поверх виртуальной ФС (isomorphic-git).
 * Чекпоинт — точка возврата в браузере; в папку на диске правки уходят
 * отдельной командой «Записать в папку».
 */
export function HistoryPanel({
  changes,
  commits,
  onCheckpoint,
  onRollback,
  onRefresh,
}: HistoryPanelProps) {
  const [message, setMessage] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [rollbackOid, setRollbackOid] = useState<string | null>(null);

  // Первое открытие панели поднимает репозиторий и читает историю.
  const bootstrappedRef = useRef(false);
  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    void onRefresh();
  }, [onRefresh]);

  const handleCheckpoint = useCallback(async () => {
    setIsBusy(true);
    setNote(null);

    try {
      const text = message.trim() || `Чекпоинт: ${filesLabel(changes.length)}`;
      const result = await onCheckpoint(text);
      setNote(result.output);
      if (result.exitCode === 0) setMessage("");
    } finally {
      setIsBusy(false);
    }
  }, [changes.length, message, onCheckpoint]);

  const handleRollback = useCallback(
    async (commit: GitCommitInfo) => {
      const confirmed = window.confirm(
        `Откатить файлы к ${commit.shortOid} «${commit.message}»?\n\n` +
          "Изменения после этого чекпоинта будут потеряны. История коммитов сохранится.",
      );
      if (!confirmed) return;

      setRollbackOid(commit.oid);
      setNote(null);

      try {
        const result = await onRollback(commit.oid);
        setNote(result.output);
      } finally {
        setRollbackOid(null);
      }
    },
    [onRollback],
  );

  return (
    <section className="rounded-2xl border border-border/60 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">История</h2>
          <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
            git в песочнице: {changesLabel(changes.length)} · {commitsLabel(commits.length)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="text-[11px] text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          обновить
        </button>
      </div>

      {changes.length > 0 ? (
        <ul className="mt-3 max-h-28 space-y-0.5 overflow-auto font-mono text-[11px] leading-5 text-muted-foreground">
          {changes.map((change) => (
            <li key={change.path} className="flex gap-2">
              <span className="w-3 shrink-0">{STATE_MARK[change.state]}</span>
              <span className="truncate">{change.path}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-[11px] leading-4 text-muted-foreground">
          Рабочий каталог чист: правки появятся здесь после работы агента или редактора.
        </p>
      )}

      <div className="mt-3 flex flex-col gap-2">
        <input
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void handleCheckpoint();
          }}
          placeholder="Сообщение чекпоинта"
          aria-label="Сообщение чекпоинта"
          className="w-full rounded-lg border border-border/60 bg-background px-2.5 py-1.5 text-xs outline-none focus-visible:border-ring"
        />
        <Button
          variant="outline"
          size="sm"
          onClick={() => void handleCheckpoint()}
          disabled={isBusy || changes.length === 0}
        >
          {isBusy ? "Коммичу…" : "Чекпоинт"}
        </Button>
      </div>

      {note ? (
        <p className="mt-2 font-mono text-[11px] leading-4 text-muted-foreground">{note}</p>
      ) : null}

      {commits.length > 0 ? (
        <ul className="mt-3 space-y-1 border-t border-border/60 pt-3 text-[11px] leading-5">
          {commits.map((commit) => (
            <li key={commit.oid} className="flex items-baseline gap-2 text-muted-foreground">
              <span className="font-mono">{commit.shortOid}</span>
              <span className="min-w-0 flex-1 truncate text-foreground">{commit.message}</span>
              <span className="shrink-0">{new Date(commit.timestamp).toLocaleDateString("ru-RU")}</span>
              <button
                type="button"
                onClick={() => void handleRollback(commit)}
                disabled={rollbackOid !== null}
                className="shrink-0 text-[10px] underline underline-offset-4 hover:text-foreground disabled:opacity-40"
              >
                {rollbackOid === commit.oid ? "откат…" : "откатить"}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
