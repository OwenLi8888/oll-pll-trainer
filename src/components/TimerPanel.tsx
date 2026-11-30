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

type Shared = { mode: Mode; settings: TrainerSettings };

export function useTimerSession({ mode, settings }: Shared) {
  const { sessions, solves } = useStore();
  const sessionId = sessions.some((s) => s.id === settings.sessionId)
    ? settings.sessionId
    : DEFAULT_SESSION;
  const inSession = useMemo(
    () => solves.filter((s) => s.sessionId === sessionId && solveMode(s) === mode),
    [solves, sessionId, mode],
  );
  return { sessionId, inSession, last: inSession.at(-1) };
}

type BoxProps = Shared & {
  caseId: string;
  scramble?: string;
  /** The filmed session this solve belongs to. */
  recordingId?: string;
  onEdge?: (running: boolean) => void;
  /** False while there is nothing to solve yet. */
  enabled?: boolean;
  onDone: () => void;
  onActive?: (active: boolean) => void;
  onRunning?: (running: boolean) => void;
  /** Fills its space with big numbers. */
  large?: boolean;
};

/** The timer itself, recording into the current session. */
export function TimerBox({
  mode,
  settings,
  caseId,
  scramble,
  recordingId,
  onEdge,
  enabled = true,
  onDone,
  onActive,
  onRunning,
  large = false,
}: BoxProps) {
  const { sessionId, inSession, last } = useTimerSession({ mode, settings });
  const before = inSession.at(-2);
  const change = last && before ? resultOf(last) - resultOf(before) : NaN;
  return (
    <SolveTimer
      last={last}
      large={large}
      change={Number.isFinite(change) ? change : null}
      showTime={settings.showTime}
      enabled={enabled}
      stages={
        (mode === "drill" ? settings.splitRecognition : settings.splitStages)
          ? MODES[mode].stages
          : NO_STAGES
      }
      onEdge={onEdge}
      onActive={onActive}
      onRunning={onRunning}
      inspection={settings.inspection && (mode === "333" || mode === "cross" || mode === "pair")}
      onSolve={(ms, penalty, splits, startedAt) => {
        addSolve({
          caseId,
          sessionId,
          ms,
          ...(mode === "drill" ? {} : { mode }),
          ...(scramble ? { scramble } : {}),
          ...(recordingId ? { recordingId, startedAt } : {}),
          ...(splits.length ? { splits } : {}),
          ...(penalty ? { penalty } : {}),
        });
        onDone();
      }}
    />
  );
}

/** The last solve, the session's figures and the session picker. */
export function SessionFigures({ mode, settings }: Shared) {
  const { cases } = useStore();
  const { sessionId, inSession, last } = useTimerSession({ mode, settings });
  const stats = useMemo(() => summarize(inSession.map(resultOf)), [inSession]);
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
        <p className="text-center text-sm text-muted-foreground tabular-nums" data-testid="last-splits">
          {last.splits.map((t, i) => `${MODES[mode].stages[i]} ${formatResult(t)}`).join(", ")}
        </p>
      )}
      <dl className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm tabular-nums">
        {figures.map(([name, value]) => (
          <div key={name} className="flex gap-1">
            <dt className="text-muted-foreground">{name}</dt>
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
