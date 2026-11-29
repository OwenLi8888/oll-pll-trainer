"use client";

import { STATUS_LABEL } from "@/components/StatusChip";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { STATUSES, type Status } from "@/lib/types";

const DOT: Record<Status, string> = {
  white: "bg-status-white border-status-white-line",
  yellow: "bg-status-yellow border-status-yellow-line",
  green: "bg-status-green border-status-green-line",
};

export function StatusDot({ status }: { status: Status }) {
  return <span aria-hidden className={`inline-block size-3 rounded-full border ${DOT[status]}`} />;
}

/** Picks any number of statuses. */
export function StatusToggles({
  value,
  onChange,
  label,
}: {
  value: Status[];
  onChange: (s: Status[]) => void;
  label: string;
}) {
  return (
    <ToggleGroup
      type="multiple"
      variant="outline"
      spacing={0}
      aria-label={label}
      value={value}
      onValueChange={(v) => onChange(STATUSES.filter((s) => v.includes(s)))}
    >
      {STATUSES.map((s) => (
        <ToggleGroupItem key={s} value={s} className="gap-2 px-3!">
          <StatusDot status={s} />
          {STATUS_LABEL[s]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
