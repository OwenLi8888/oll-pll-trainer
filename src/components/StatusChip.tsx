"use client";

import { STATUSES, type Status } from "@/lib/types";

export const STATUS_LABEL: Record<Status, string> = {
  white: "Don't know",
  yellow: "Learning",
  green: "Learned",
};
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
  const style = `rounded-full border px-3 py-1 text-xs font-semibold ${STATUS_CARD[status]}`;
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
