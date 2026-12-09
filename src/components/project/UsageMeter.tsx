import type { UsageEntry } from "@/hooks/use-mentor-chat";
import {
  cacheHitRate,
  estimateCostUsd,
  formatPercent,
  formatTokens,
  formatUsd,
  type Usage,
} from "@/lib/client/usage";

interface UsageMeterProps {
  totals: Usage;
  usageLog: UsageEntry[];
  isStreaming: boolean;
}

/** Маленький виджет экономики: токены, попадание в кэш, стоимость по цене off-peak. */
export function UsageMeter({ totals, usageLog, isStreaming }: UsageMeterProps) {
  const hitRate = cacheHitRate(totals);
  const cost = estimateCostUsd(totals);
  const lastEntry = usageLog[usageLog.length - 1];

  return (
    <div className="rounded-2xl border border-border/60 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-medium">Токены и кэш</p>
        <p className="font-mono text-xs text-muted-foreground">
          {usageLog.length} {usageLog.length === 1 ? "запрос" : "запросов"}
        </p>
      </div>

      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-foreground transition-[width] duration-300"
          style={{ width: `${Math.round(hitRate * 100)}%` }}
        />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Кэш: {formatPercent(hitRate)} · {formatUsd(cost)} off-peak
      </p>

      <dl className="mt-4 grid grid-cols-3 gap-2 text-xs">
        <div>
          <dt className="text-muted-foreground">Вход</dt>
          <dd className="mt-1 font-mono">{formatTokens(totals.promptTokens)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Из кэша</dt>
          <dd className="mt-1 font-mono">{formatTokens(totals.cacheHitTokens)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Выход</dt>
          <dd className="mt-1 font-mono">{formatTokens(totals.completionTokens)}</dd>
        </div>
      </dl>

      {usageLog.length > 0 ? (
        <div className="mt-4 border-t border-border/60 pt-3">
          <p className="text-xs text-muted-foreground">По запросам</p>
          <ul className="mt-2 space-y-1 font-mono text-[11px] leading-5">
            {usageLog.map((entry) => (
              <li key={entry.index} className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">#{entry.index}</span>
                <span>hit {formatPercent(entry.hitRate)}</span>
                <span className="text-muted-foreground">
                  {formatTokens(entry.promptTokens)}→{formatTokens(entry.completionTokens)}
                </span>
              </li>
            ))}
          </ul>
          {lastEntry && lastEntry.cacheHitTokens === 0 && usageLog.length > 1 ? (
            <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
              Кэш не сработал: префикс изменился или запись ещё не готова (DeepSeek пишет кэш с
              задержкой в несколько секунд).
            </p>
          ) : null}
        </div>
      ) : null}

      {isStreaming ? <p className="mt-3 text-xs text-muted-foreground">Стрим идёт…</p> : null}
    </div>
  );
}
