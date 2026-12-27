type DataFlowProps = {
  stays: string[];
  leaves: string[];
  note?: string;
};

export function DataFlow({ stays, leaves, note }: DataFlowProps) {
  return (
    <div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-border/60 bg-background p-6">
          <p className="text-sm font-medium">Остаётся на устройстве</p>
          <ul className="mt-4 space-y-3 text-sm text-muted-foreground">
            {stays.map((item) => (
              <li key={item} className="flex gap-3">
                <span
                  aria-hidden
                  className="mt-2.5 size-1.5 shrink-0 rounded-full bg-foreground/60"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl border border-border/60 p-6">
          <p className="text-sm font-medium">Уходит в модель</p>
          <ul className="mt-4 space-y-3 text-sm text-muted-foreground">
            {leaves.map((item) => (
              <li key={item} className="flex gap-3">
                <span
                  aria-hidden
                  className="mt-2.5 size-1.5 shrink-0 rounded-full bg-foreground/20"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {note ? <p className="mt-4 text-sm text-muted-foreground">{note}</p> : null}
    </div>
  );
}
