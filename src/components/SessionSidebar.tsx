"use client";

import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { SessionPicker } from "@/components/SessionPicker";
import { SolveActions } from "@/components/SolveActions";
import { useTimerSession } from "@/components/TimerPanel";
import { MODES, type Mode } from "@/lib/modes";
import { saveTrainer } from "@/lib/store";
import {
  averageOf,
  averages,
  formatResult,
  formatSolve,
  resultOf,
  rolling,
  summarize,
} from "@/lib/times";
import type { TrainerSettings } from "@/lib/trainer";

const LIST_SIZE = 200;
const SHOWN = ["single", "mo3", "ao5", "ao12"];

/** The session: its averages, then every time with the newest on top. */
export function SessionSidebar({ mode, settings }: { mode: Mode; settings: TrainerSettings }) {
  const { sessionId, inSession } = useTimerSession({ mode, settings });
  const [open, setOpen] = useState<string | null>(null);
  const results = useMemo(() => inSession.map(resultOf), [inSession]);
  const stats = useMemo(() => summarize(results), [results]);
  const rows = useMemo(() => averages(results).filter((r) => SHOWN.includes(r.name)), [results]);
  const list = useMemo(() => {
    const ao5 = rolling(results, 5, averageOf);
    const ao12 = rolling(results, 12, averageOf);
    return inSession
      .map((solve, i) => ({ solve, n: i + 1, result: results[i], ao5: ao5[i], ao12: ao12[i] }))
      .slice(-LIST_SIZE)
      .reverse();
  }, [inSession, results]);

  return (
    <section
      className="panel flex min-h-0 flex-col gap-2 p-3 text-sm lg:h-full"
      aria-label="Session times"
    >
      <SessionPicker
        value={sessionId}
        onChange={(id) => saveTrainer({ ...settings, sessionId: id })}
      />
      <table className="w-full text-center tabular-nums" aria-label="Session averages">
        <thead>
          <tr className="border-b border-border">
            <td />
            <th className="py-0.5 font-medium">current</th>
            <th className="py-0.5 font-medium">best</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <th className="py-0.5 font-medium">{r.name === "single" ? "time" : r.name}</th>
              <td>{formatResult(r.current)}</td>
              <td>{formatResult(r.best)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-y border-border py-1 text-center font-semibold tabular-nums">
        {`solves ${stats.solved}/${stats.count}, mean ${formatResult(stats.mean)}`}
      </p>
      <div
        className="max-h-96 min-h-0 overflow-y-auto lg:max-h-none lg:flex-1"
        data-testid="session-list"
        tabIndex={0}
        role="group"
        aria-label="Times, newest first"
      >
        <table className="w-full text-center tabular-nums">
          <thead className="sticky top-0 bg-card">
            <tr>
              <th className="py-1 font-medium text-muted-foreground">#</th>
              <th className="py-1 font-medium">time</th>
              <th className="py-1 font-medium">ao5</th>
              <th className="py-1 font-medium">ao12</th>
            </tr>
          </thead>
          <tbody>
            {list.map(({ solve, n, result, ao5, ao12 }) => (
              <Fragment key={solve.id}>
                <tr className="border-t border-border">
                  <td className="text-muted-foreground">{n}</td>
                  <td>
                    <button
                      className={`min-h-7 w-full cursor-pointer ${
                        result === stats.best && Number.isFinite(result)
                          ? "font-bold text-primary"
                          : ""
                      }`}
                      aria-expanded={open === solve.id}
                      onClick={() => setOpen(open === solve.id ? null : solve.id)}
                    >
                      {formatSolve(solve)}
                    </button>
                  </td>
                  <td>{formatResult(ao5)}</td>
                  <td>{formatResult(ao12)}</td>
                </tr>
                {open === solve.id && (
                  <tr>
                    <td colSpan={4} className="pb-2">
                      <span className="flex flex-col items-center gap-1">
                        <SolveActions solve={solve} />
                        {solve.splits && (
                          <span className="text-xs text-muted-foreground">
                            {solve.splits
                              .map((t, i) => `${MODES[mode].stages[i]} ${formatResult(t)}`)
                              .join(", ")}
                          </span>
                        )}
                        {solve.scramble && <span className="alg text-xs">{solve.scramble}</span>}
                      </span>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <p className="py-2 text-center text-muted-foreground">No times yet.</p>}
      </div>
      <Link href="/times" className="text-center text-xs underline">
        All times and graphs
      </Link>
    </section>
  );
}
