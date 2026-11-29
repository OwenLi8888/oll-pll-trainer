"use client";

import { editSolve } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { formatSolve, type Penalty } from "@/lib/times";
import type { TimedSolve } from "@/lib/state";

/** +2, DNF and delete for one solve. */
export function SolveActions({ solve }: { solve: TimedSolve }) {
  const toggle = (p: Penalty) =>
    editSolve(solve.id, { penalty: solve.penalty === p ? undefined : p });
  return (
    <span className="inline-flex gap-1">
      {(["+2", "DNF"] as const).map((p) => (
        <Button
          key={p}
          variant={solve.penalty === p ? "default" : "outline"} size="sm"
          aria-pressed={solve.penalty === p}
          onClick={() => toggle(p)}
        >
          {p}
        </Button>
      ))}
      <Button
        variant="outline" size="sm"
        onClick={() => {
          if (window.confirm(`Delete ${formatSolve(solve)}?`)) editSolve(solve.id, { deleted: true });
        }}
      >
        Delete
      </Button>
    </span>
  );
}
