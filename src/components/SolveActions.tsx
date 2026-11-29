"use client";

import { editSolve } from "@/lib/store";
import { formatSolve, type Penalty } from "@/lib/times";
import type { TimedSolve } from "@/lib/state";

/** +2, DNF and delete for one solve. */
export function SolveActions({ solve }: { solve: TimedSolve }) {
  const toggle = (p: Penalty) =>
    editSolve(solve.id, { penalty: solve.penalty === p ? undefined : p });
  return (
    <span className="inline-flex gap-1">
      {(["+2", "DNF"] as const).map((p) => (
        <button
          key={p}
          className={`btn min-h-8 px-2 text-xs ${solve.penalty === p ? "btn-primary" : ""}`}
          aria-pressed={solve.penalty === p}
          onClick={() => toggle(p)}
        >
          {p}
        </button>
      ))}
      <button
        className="btn min-h-8 px-2 text-xs"
        onClick={() => {
          if (window.confirm(`Delete ${formatSolve(solve)}?`)) editSolve(solve.id, { deleted: true });
        }}
      >
        Delete
      </button>
    </span>
  );
}
