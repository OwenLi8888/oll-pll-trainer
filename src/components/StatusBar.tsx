import { STATUS_LABEL } from "@/components/StatusChip";
import { STATUSES, type Case, type Status } from "@/lib/types";

const FILL: Record<Status, string> = {
  white: "bg-status-white border border-status-white-line",
  yellow: "bg-status-yellow",
  green: "bg-status-green",
};
const ORDER: Status[] = [...STATUSES].reverse(); // learned first

/** How a set is going: one bar split by status, with the numbers beside it. */
export function StatusBar({ label, cases }: { label: string; cases: Case[] }) {
  const counts = ORDER.map((s) => ({ status: s, n: cases.filter((c) => c.status === s).length }));
  return (
    <div className="flex flex-1 flex-col gap-2">
      <p className="flex items-baseline justify-between gap-4 text-sm">
        <span className="font-semibold">{label}</span>
        <span className="text-muted-foreground tabular-nums" data-testid={`count-${label}`}>
          {counts.map((c) => `${c.n} ${c.status}`).join(", ")}
        </span>
      </p>
      <div
        className="flex h-2 gap-0.5"
        role="img"
        aria-label={`${label}: ${counts.map((c) => `${c.n} ${STATUS_LABEL[c.status]}`).join(", ")}`}
      >
        {counts
          .filter((c) => c.n > 0)
          .map((c) => (
            <div key={c.status} className={`rounded-full ${FILL[c.status]}`} style={{ flexGrow: c.n }} />
          ))}
      </div>
    </div>
  );
}
