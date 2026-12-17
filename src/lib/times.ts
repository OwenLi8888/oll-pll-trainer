/* Solve times and the statistics on them, using the usual speedcubing (WCA style) rules. */

import { TIMER_MODES, type Mode } from "./modes";

export type Penalty = "+2" | "DNF";

export type Solve = {
  caseId: string; // "" for modes that are not of one case, and for OLL and PLL times moved from another kind
  sessionId: string;
  ms: number; // raw time, before any penalty
  penalty?: Penalty;
  mode?: Mode; // missing means a trainer drill
  scramble?: string;
  splits?: number[]; // ms spent on each stage, in order; may stop short on a DNF
  recordingId?: string; // the recorded session it belongs to
  startedAt?: number; // ms since 1970 when the clock started, for finding it in a video
  count?: number; // cases in a trainer round; rounds of different sizes are not compared
  at: string;
  editedAt?: string;
  deleted?: true; // kept as a marker so a delete reaches every device
};

export type TimeSession = { name: string; updatedAt: string; deleted?: true };

/** Which two faces the camera sees, named as the person solving sees them. */
export type CameraView = "UF" | "UB";
/** A session filmed by a phone. Its solves point back to it. */
export type Recording = {
  startedAt: number; // ms since 1970
  endedAt?: number;
  view: CameraView;
  beeps: boolean; // a beep at each start and stop, to check the sync against
  updatedAt: string;
  deleted?: true;
};

/** Always exists, so there is somewhere to record before any session is made. */
export const DEFAULT_SESSION = "default";
export const MAX_SOLVE_MS = 60 * 60 * 1000;
export const MAX_ROUND_CASES = 1000;
const ID = /^[a-z0-9]{1,24}$/;
export const validId = (id: string) => ID.test(id);
export const newId = () =>
  Date.now().toString(36) + Math.floor(Math.random() * 36 ** 4).toString(36);

export const solveMode = (s: Pick<Solve, "mode">): Mode => s.mode ?? "drill";

/**
 * Kinds a solve can be moved between after the fact, for times recorded under
 * the wrong one: every kind the Timer page times. Trainer drills time spotting
 * and doing one case, which no other kind does.
 */
export const MOVABLE_MODES: readonly Mode[] = TIMER_MODES;
export const canMove = (from: Mode, to: Mode) =>
  from !== to && MOVABLE_MODES.some((m) => m === from) && MOVABLE_MODES.some((m) => m === to);

/**
 * The solve as a solve of another kind. Its stage times were of the old kind's
 * stages, so they go. So does its case: an OLL case is not a PLL case, and a
 * full scramble does not decide either, so a time moved to OLL or PLL has no case.
 */
export function movedTo<T extends Solve>(solve: T, mode: Mode): T {
  const moved = { ...solve, mode, caseId: "" };
  delete moved.splits;
  return moved;
}
export const solveStamp = (s: Solve) => s.editedAt ?? s.at;

const INSPECTION_MS = 15000;
const LATE_MS = 2000;

/** What starting after this much inspection costs. */
export const inspectionPenalty = (ms: number): Penalty | undefined =>
  ms > INSPECTION_MS + LATE_MS ? "DNF" : ms > INSPECTION_MS ? "+2" : undefined;
/** What the clock shows during inspection: seconds left, then the penalty. */
export const inspectionText = (ms: number): string =>
  inspectionPenalty(ms) ?? String(Math.max(1, Math.ceil((INSPECTION_MS - ms) / 1000)));

/** Infinity means DNF. null means there are not enough solves. */
export type Result = number | null;

export const resultOf = (s: Pick<Solve, "ms" | "penalty">): number =>
  s.penalty === "DNF" ? Infinity : s.ms + (s.penalty === "+2" ? 2000 : 0);

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Mean of exactly these results. One DNF makes it a DNF. */
export const meanOf = (xs: number[]): Result => (xs.length ? sum(xs) / xs.length : null);

/** Average with the best and worst 5% (at least one each) dropped. */
export function averageOf(xs: number[]): Result {
  if (xs.length < 3) return null;
  const trim = Math.ceil(xs.length / 20);
  const sorted = [...xs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return meanOf(sorted.slice(trim, xs.length - trim));
}

/** One value per solve: the result of the `size` solves ending there. */
export function rolling(xs: number[], size: number, of: (w: number[]) => Result): Result[] {
  return xs.map((_, i) => (i + 1 < size ? null : of(xs.slice(i + 1 - size, i + 1))));
}

const best = (xs: Result[]): Result =>
  xs.reduce((a, b) => (b === null ? a : a === null || b < a ? b : a), null);
const last = (xs: Result[]): Result => xs.at(-1) ?? null;

const ROWS = [
  { name: "single", size: 1, of: meanOf },
  { name: "mo3", size: 3, of: meanOf },
  { name: "ao5", size: 5, of: averageOf },
  { name: "ao12", size: 12, of: averageOf },
  { name: "ao50", size: 50, of: averageOf },
  { name: "ao100", size: 100, of: averageOf },
];

export type Summary = {
  count: number;
  solved: number;
  best: Result;
  worst: Result;
  last: Result;
  mean: Result; // of every solve that is not a DNF
  deviation: Result;
  currentAo5: Result;
  bestAo5: Result;
  currentMo3: Result;
  bestMo3: Result;
};

/** `xs` is oldest first. */
export function summarize(xs: number[]): Summary {
  const done = xs.filter(Number.isFinite);
  const mean = meanOf(done);
  const ao5 = rolling(xs, 5, averageOf);
  const mo3 = rolling(xs, 3, meanOf);
  return {
    count: xs.length,
    solved: done.length,
    best: best(xs),
    worst: xs.length ? xs.reduce((a, b) => Math.max(a, b)) : null,
    last: last(xs),
    mean: mean ?? (xs.length ? Infinity : null),
    deviation:
      done.length > 1 && mean !== null
        ? Math.sqrt(sum(done.map((x) => (x - mean) ** 2)) / (done.length - 1))
        : null,
    currentAo5: last(ao5),
    bestAo5: best(ao5),
    currentMo3: last(mo3),
    bestMo3: best(mo3),
  };
}

/** Current and best of each average type. */
export const averages = (xs: number[]) =>
  ROWS.map(({ name, size, of }) => {
    const values = rolling(xs, size, of);
    return { name, current: last(values), best: best(values) };
  });

/** 12.34, 1:02.05, DNF, or a dash when there is nothing to show. */
export function formatResult(r: Result): string {
  if (r === null) return "-";
  if (!Number.isFinite(r)) return "DNF";
  const cs = Math.floor(r / 10 + 1e-6);
  const minutes = Math.floor(cs / 6000);
  const seconds = ((cs % 6000) / 100).toFixed(2);
  return minutes ? `${minutes}:${seconds.padStart(5, "0")}` : seconds;
}
export const formatSolve = (s: Pick<Solve, "ms" | "penalty">) =>
  s.penalty === "DNF"
    ? `DNF(${formatResult(s.ms)})`
    : formatResult(resultOf(s)) + (s.penalty === "+2" ? "+" : "");

/** Per stage, over finished solves that have every stage. `share` is its part of the total time. */
export function stageStats(solves: Pick<Solve, "penalty" | "splits">[], stages: string[]) {
  const full = solves.flatMap((s) =>
    s.splits?.length === stages.length && s.penalty !== "DNF" ? [s.splits] : [],
  );
  const total = sum(full.flat());
  return stages.map((name, i) => {
    const xs = full.map((splits) => splits[i]);
    const s = summarize(xs);
    return {
      name,
      count: xs.length,
      best: s.best,
      mean: s.mean,
      currentAo5: s.currentAo5,
      bestAo5: s.bestAo5,
      share: total ? sum(xs) / total : null,
    };
  });
}

/** For the graph: each solve with the ao5 ending there, and whether it beat every earlier one. */
export function progress<T extends Pick<Solve, "ms" | "penalty">>(solves: T[]) {
  const results = solves.map(resultOf);
  const ao5 = rolling(results, 5, averageOf);
  let bestSoFar = Infinity;
  return solves.map((solve, i) => {
    const isBest = results[i] < bestSoFar;
    if (isBest) bestSoFar = results[i];
    return { solve, result: results[i], ao5: ao5[i], best: isBest };
  });
}

/** Round axis values, in ms, that cover every value. */
export function chartTicks(values: number[], count = 4): number[] {
  if (!values.length) return [];
  const low = values.reduce((a, b) => Math.min(a, b));
  const high = values.reduce((a, b) => Math.max(a, b));
  const rough = Math.max((high - low) / count, 50);
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * unit).find((s) => s >= rough)!;
  const first = Math.floor(low / step) * step;
  const ticks = [];
  for (let t = first; t < high + step; t += step) ticks.push(t);
  return ticks.length > 1 ? ticks : [first, first + step];
}

export type SortValue = string | number | null;
/** For Array.sort. Missing values stay at the bottom in both directions. */
export function compareValues(a: SortValue, b: SortValue, descending: boolean): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  const order =
    typeof a === "string" && typeof b === "string"
      ? a.localeCompare(b, undefined, { numeric: true })
      : a < b
        ? -1
        : a > b
          ? 1
          : 0;
  return descending ? -order : order;
}
