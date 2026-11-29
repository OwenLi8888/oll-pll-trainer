"use client";

import { STATUSES, type Status } from "@/lib/types";

export const STATUS_LABEL: Record<Status, string> = {
  white: "Don't know",
  yellow: "Learning",
  green: "Learned",
};
export const STATUS_STYLE: Record<Status, string> = {
  white: "bg-status-white text-status-white-ink border-status-white-line",
  yellow: "bg-status-yellow text-status-yellow-ink border-status-yellow-line",
  green: "bg-status-green text-status-green-ink border-status-green-line",
};
/** Colors for a whole library box. */
export const STATUS_CARD: Record<Status, string> = {
  white: "bg-status-white text-status-white-ink border-status-white-line",
  yellow: "bg-status-yellow text-status-yellow-ink border-status-yellow-line",
  green: "bg-status-green text-status-green-ink border-status-green-line",
};
export const nextStatus = (s: Status) => STATUSES[(STATUSES.indexOf(s) + 1) % STATUSES.length];

export function StatusChip({
  status,
  onChange,
  name,
}: {
  status: Status;
  onChange?: (s: Status) => void;
  name: string;
}) {
  const style = `rounded-full border px-3 py-1 text-xs font-semibold ${STATUS_STYLE[status]}`;
  if (!onChange) return <span className={style}>{STATUS_LABEL[status]}</span>;
  return (
    <button
      className={`${style} cursor-pointer`}
      onClick={() => onChange(nextStatus(status))}
      aria-label={`${name}: ${STATUS_LABEL[status]}. Change status`}
    >
      {STATUS_LABEL[status]}
    </button>
  );
}

/** Three-way status picker. */
export function StatusPicker({
  status,
  onChange,
}: {
  status: Status;
  onChange: (s: Status) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
      {STATUSES.map((s) => (
        <button
          key={s}
          aria-pressed={s === status}
          onClick={() => onChange(s)}
          className={`min-h-10 cursor-pointer rounded-full border px-4 text-sm font-semibold ${STATUS_STYLE[s]} ${
            s === status ? "ring-2 ring-ring ring-offset-2 ring-offset-background" : "opacity-60"
          }`}
        >
          {STATUS_LABEL[s]}
        </button>
      ))}
    </div>
  );
}
