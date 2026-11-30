import type { KPattern, KTransformation } from "cubing/kpuzzle";
import {
  caseSignature,
  f2lSolved,
  getKPuzzle,
  llOriented,
  llSolved,
  signatureOf,
  solvedUpToAuf,
  withoutRotation,
} from "./cube";
import { isRotation, type Reconstruction, type TimedMove } from "./moves";
import type { CaseSet, SeedCase } from "./types";

/* What happened in a solve, from its move list alone. */

export const STEP_NAMES = [
  "Cross",
  "Pair 1",
  "Pair 2",
  "Pair 3",
  "Pair 4",
  "OLL",
  "PLL",
  "AUF",
] as const;
export type StepName = (typeof STEP_NAMES)[number];

/** The rotation that puts each cross color on the bottom. */
const CROSS_DOWN = { white: "z2", yellow: "", green: "x'", blue: "x", red: "z", orange: "z'" };
export type CrossColor = keyof typeof CROSS_DOWN;

export type Step = {
  name: StepName;
  /** Moves from `from` up to but not including `to` belong to this step. */
  from: number;
  to: number;
  start: number; // when the step before ended
  end: number;
  recognition: number; // the pause before its first move
  execution: number;
  moves: number; // rotations not counted
  tps: number | null; // over the execution
};

export type Analysis = {
  steps: Step[]; // only the ones that were finished
  solved: boolean;
  end: number; // of the last move
  moves: number;
  ollCase: string | null; // null when skipped or never reached
  pllCase: string | null;
};

/** Corner and edge of each F2L pair when the cross is on the bottom. */
const SLOTS = [
  [4, 8],
  [5, 9],
  [6, 11],
  [7, 10],
];

const crossSolved = ({ patternData: { EDGES: e } }: KPattern) =>
  [4, 5, 6, 7].every((i) => e.pieces[i] === i && e.orientation[i] === 0);
const pairsSolved = ({ patternData: { EDGES: e, CORNERS: c } }: KPattern) =>
  SLOTS.filter(
    ([corner, edge]) =>
      c.pieces[corner] === corner &&
      c.orientation[corner] === 0 &&
      e.pieces[edge] === edge &&
      e.orientation[edge] === 0,
  ).length;

/** What each step in STEP_NAMES is finished by. */
const GOALS: ((p: KPattern) => boolean)[] = [
  crossSolved,
  ...[1, 2, 3, 4].map((n) => (p: KPattern) => crossSolved(p) && pairsSolved(p) >= n),
  (p) => f2lSolved(p) && llOriented(p),
  solvedUpToAuf,
  llSolved,
];

/** Which case each signature is. Built once per list. */
const tables = new Map<SeedCase[], Promise<Map<string, string>>>();
function caseTable(seed: SeedCase[]) {
  let table = tables.get(seed);
  if (!table) {
    table = Promise.all(
      seed.map(async (c) => [`${c.set} ${await caseSignature(c.set, c.jpermAlg)}`, c.id] as const),
    ).then((entries) => new Map(entries));
    tables.set(seed, table);
  }
  return table;
}

/** The cube after each move, seen with the cross on the bottom however it is really held. */
async function statesOf(scramble: string, moves: TimedMove[], cross: CrossColor) {
  const puzzle = await getKPuzzle();
  const down = puzzle.algToTransformation(CROSS_DOWN[cross]);
  const solved = puzzle.defaultPattern();
  const out: { pattern: KPattern; change: KTransformation }[] = [];
  let held = solved.applyAlg(scramble);
  for (let i = 0; i <= moves.length; i++) {
    if (i > 0) held = held.applyMove(moves[i - 1].move);
    const upright = (await withoutRotation(held)).experimentalToTransformation();
    if (!upright) throw new Error("Not a legal cube");
    const change = down.invert().applyTransformation(upright).applyTransformation(down);
    out.push({ pattern: solved.applyTransformation(change), change });
  }
  return out;
}

export async function analyze(
  { scramble, moves }: Pick<Reconstruction, "scramble" | "moves">,
  seed: SeedCase[],
  cross: CrossColor = "white",
): Promise<Analysis> {
  const states = await statesOf(scramble, moves, cross);
  const steps: Step[] = [];
  let from = 0;
  for (const [k, reached] of GOALS.entries()) {
    const found = states.slice(from).findIndex(({ pattern }) => reached(pattern));
    if (found < 0) break;
    const to = from + found;
    const start = steps.at(-1)?.end ?? 0;
    const end = to > from ? Math.max(start, moves[to - 1].tEnd) : start;
    const begins = to > from ? Math.max(start, moves[from].tStart) : start;
    const execution = end - begins;
    const count = moves.slice(from, to).filter((m) => !isRotation(m.move)).length;
    steps.push({
      name: STEP_NAMES[k],
      from,
      to,
      start,
      end,
      recognition: begins - start,
      execution,
      moves: count,
      tps: count && execution > 0 ? (count * 1000) / execution : null,
    });
    from = to;
  }

  const table = await caseTable(seed);
  const caseAfter = (before: StepName, set: CaseSet) => {
    const ready = steps.find((s) => s.name === before);
    const step = steps.find((s) => s.name === set);
    // Finished without a move means it was skipped.
    if (!ready || (step && step.from === step.to)) return null;
    return table.get(`${set} ${signatureOf(set, states[ready.to].change)}`) ?? null;
  };
  return {
    steps,
    solved: llSolved(states[states.length - 1].pattern),
    end: moves.at(-1)?.tEnd ?? 0,
    moves: moves.filter((m) => !isRotation(m.move)).length,
    ollCase: caseAfter("Pair 4", "OLL"),
    pllCase: caseAfter("OLL", "PLL"),
  };
}

export const SPLITS = ["Cross", "F2L", "OLL", "PLL"] as const;
export type Split = (typeof SPLITS)[number];
/** AUF counts as part of PLL, as it does on the timer. */
const PARTS: Record<Split, StepName[]> = {
  Cross: ["Cross"],
  F2L: ["Pair 1", "Pair 2", "Pair 3", "Pair 4"],
  OLL: ["OLL"],
  PLL: ["PLL", "AUF"],
};
export type Splits = Record<Split, number | null>;

/** ms spent on each stage, or null for one that was not finished. */
export function splitsOf({ steps }: Pick<Analysis, "steps">): Splits {
  const of = (split: Split) => {
    const parts = PARTS[split].flatMap((name) => steps.filter((s) => s.name === name));
    if (parts.length < PARTS[split].length) return null;
    return parts.reduce((sum, p) => sum + (p.end - p.start), 0);
  };
  return { Cross: of("Cross"), F2L: of("F2L"), OLL: of("OLL"), PLL: of("PLL") };
}

export type CaseTime = { caseId: string; recognition: number; execution: number };
/** What lists and averages need, without the moves. */
export type Summary = {
  end: number;
  moves: number;
  solved: boolean;
  splits: Splits;
  cases: CaseTime[];
};
export function summaryOf(a: Analysis): Summary {
  const cases: CaseTime[] = [];
  for (const [caseId, name] of [
    [a.ollCase, "OLL"],
    [a.pllCase, "PLL"],
  ] as const) {
    const step = a.steps.find((s) => s.name === name);
    if (caseId && step)
      cases.push({ caseId, recognition: step.recognition, execution: step.execution });
  }
  return { end: a.end, moves: a.moves, solved: a.solved, splits: splitsOf(a), cases };
}

const turnsOf = (moves: TimedMove[]) => moves.filter((m) => !isRotation(m.move));

/** Turns per second in each bin. The last bin may be shorter. */
export function tpsBins(moves: TimedMove[], end: number, width: number) {
  const bins = Array.from({ length: Math.max(1, Math.ceil(end / width)) }, (_, i) => ({
    start: i * width,
    end: Math.min((i + 1) * width, Math.max(end, 1)),
    count: 0,
  }));
  for (const m of turnsOf(moves))
    bins[Math.min(Math.floor(m.tStart / width), bins.length - 1)].count++;
  return bins.map((b) => ({ ...b, tps: (b.count * 1000) / (b.end - b.start) }));
}

/** Turns per second around each moment, over `window` ms or what there is of it at the ends. */
export function rollingTps(moves: TimedMove[], end: number, window = 1000, every = 50) {
  const starts = turnsOf(moves).map((m) => m.tStart);
  const out: { t: number; tps: number }[] = [];
  for (let t = 0; t <= end; t += every) {
    const low = Math.max(0, t - window / 2);
    const high = Math.min(end, t + window / 2);
    const n = starts.filter((s) => s >= low && s < high).length;
    out.push({ t, tps: high > low ? (n * 1000) / (high - low) : 0 });
  }
  return out;
}
