"use client";

import Link from "next/link";
import { useMemo } from "react";
import { SessionPicker } from "@/components/SessionPicker";
import { SolveActions } from "@/components/SolveActions";
import { SolveTimer } from "@/components/SolveTimer";
import { MODES, type Mode } from "@/lib/modes";
import { addSolve, saveTrainer, useStore } from "@/lib/store";
import {
  DEFAULT_SESSION,
  formatResult,
  formatSolve,
  resultOf,
  solveMode,
  summarize,
} from "@/lib/times";
import type { TrainerSettings } from "@/lib/trainer";

const NO_STAGES: string[] = [];

/** The timer with the current session's figures for one kind of solve. */
export function TimerPanel({
  mode,
  caseId,
  scramble,
  settings,
  enabled = true,
  onDone,
}: {
  mode: Mode;
  caseId: string;
  scramble?: string;
  settings: TrainerSettings;
  /** False while there is nothing to solve yet. */
  enabled?: boolean;
  onDone: () => void;
}) {
  const { sessions, solves, cases } = useStore();
  const sessionId = sessions.some((s) => s.id === settings.sessionId)
    ? settings.sessionId
    : DEFAULT_SESSION;
  const inSession = useMemo(
    () => solves.filter((s) => s.sessionId === sessionId && solveMode(s) === mode),
    [solves, sessionId, mode],
  );
  const stats = useMemo(() => summarize(inSession.map(resultOf)), [inSession]);
  const last = inSession.at(-1);
  const stages = settings.trackStages ? MODES[mode].stages : NO_STAGES;
  const lastCase = last && cases.find((c) => c.id === last.caseId);
  const figures: [string, string][] = [
    ["Solves", String(stats.count)],
    ["Best", formatResult(stats.best)],
    ["Current ao5", formatResult(stats.currentAo5)],
    ["Best ao5", formatResult(stats.bestAo5)],
    ["Mean", formatResult(stats.mean)],
    ["Best mean", formatResult(stats.bestMo3)],
  ];
  return (
    <div className="flex flex-col gap-2">
      <SolveTimer
        last={last}
        showTime={settings.showTime}
        enabled={enabled}
        stages={stages}
        onSolve={(ms, dnf, splits) => {
          addSolve({
            caseId,
            sessionId,
            ms,
            ...(mode === "drill" ? {} : { mode }),
            ...(scramble ? { scramble } : {}),
            ...(splits.length ? { splits } : {}),
            ...(dnf ? { penalty: "DNF" as const } : {}),
          });
          onDone();
        }}
      />
      {last && (
        <p
          className="flex flex-wrap items-center justify-center gap-2 text-sm"
          data-testid="last-solve"
        >
          <span>{`Last: ${formatSolve(last)}${lastCase ? `, ${lastCase.displayName}` : ""}`}</span>
          <SolveActions solve={last} />
        </p>
      )}
      {last?.splits && (
        <p className="text-center text-sm text-muted tabular-nums" data-testid="last-splits">
          {last.splits.map((t, i) => `${MODES[mode].stages[i]} ${formatResult(t)}`).join(", ")}
        </p>
      )}
      <dl className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm tabular-nums">
        {figures.map(([name, value]) => (
          <div key={name} className="flex gap-1">
            <dt className="text-muted">{name}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <SessionPicker
          value={sessionId}
          onChange={(id) => saveTrainer({ ...settings, sessionId: id })}
        />
        <Link href="/times" className="text-sm underline">
          All times
        </Link>
      </div>
    </div>
  );
}
