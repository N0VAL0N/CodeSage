import { compare } from "@/lib/landing-v2/content";

export default function ComparisonTable() {
  return (
    <div className="overflow-x-auto rounded-2xl border border-lp-line">
      <table>
        <thead>
          <tr>
            {compare.head.map((h: string) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {compare.rows.map((r: string[]) => (
            <tr key={r[0]}>
              {r.map((c: string, j: number) => (
                <td key={j} className={j === 0 ? "" : "text-lp-muted"}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
