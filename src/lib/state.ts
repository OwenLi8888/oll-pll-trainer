import defaultsJson from "../../data/defaults.json";
import seedJson from "../../data/seed.json";
import { isMode, MODES } from "./modes";
import {
  DEFAULT_SESSION,
  MAX_ROUND_CASES,
  MAX_SOLVE_MS,
  solveStamp,
  validId,
  type Recording,
  type Solve,
  type TimeSession,
} from "./times";
import { cleanTrainerSettings, type TrainerSettings } from "./trainer";
import { STATUSES, type Case, type CaseEdit, type Defaults, type Seen, type SeedCase, type Status } from "./types";

export const SEED = seedJson as SeedCase[];
export const DEFAULTS = defaultsJson as Defaults;
/** Angles saved before this belong to JPerm's algs, which were the defaults until then. */
export const DEFAULTS_SINCE = "2026-12-01T18:25:00.000Z";
const SEED_IDS = new Set(SEED.map((c) => c.id));
export const EPOCH = new Date(0).toISOString();

/** Everything the user owns, stored as one JSON document. */
export type AppState = {
  version: 1;
  cases: Record<string, CaseEdit>;
  trainer: { settings: TrainerSettings; updatedAt: string } | null;
  sessions: Record<string, TimeSession>;
  solves: Record<string, Solve>;
  seen: Record<string, Seen>;
  recordings: Record<string, Recording>;
};

export const emptyState = (): AppState => ({
  version: 1,
  cases: {},
  trainer: null,
  sessions: {},
  solves: {},
  seen: {},
  recordings: {},
});

export const MAX_ALGS = 20;

const defaultAlg = (seed: SeedCase) => DEFAULTS[seed.id]?.alg ?? seed.jpermAlg;

/** Saved algs, including one set before lists existed. The default and JPerm's main one are listed separately. */
function savedAlgs(seed: SeedCase, edit: CaseEdit | undefined): string[] {
  const all = [...(edit?.algs ?? []), ...(edit?.myAlg ? [edit.myAlg] : [])];
  return [...new Set(all)].filter((a) => a !== seed.jpermAlg && a !== defaultAlg(seed));
}

/** Edit that starts using an alg. The saved angle belonged to the old alg, so it starts over. */
export function chooseAlg(c: Case, alg: string) {
  if (alg === activeAlg(c)) return {};
  return { myAlg: alg === c.defaultAlg ? null : alg, turns: 0 };
}
/** Edit that saves an alg in the list and starts using it. The oldest drops off a full list. */
export function saveAlg(c: Case, alg: string) {
  const known = [...c.algs, c.defaultAlg, c.jpermAlg].includes(alg);
  return {
    ...chooseAlg(c, alg),
    algs: known ? c.algs : [...c.algs, alg].slice(-MAX_ALGS),
  };
}
/** Edit that forgets an alg, going back to the default if it was in use. */
export function removeAlg(c: Case, alg: string) {
  return {
    algs: c.algs.filter((a) => a !== alg),
    ...(alg === activeAlg(c) ? { myAlg: null, turns: 0 } : {}),
  };
}

const NEVER_SEEN: Seen = { count: 0, since: 0, lastAt: null, updatedAt: EPOCH };

/** The record after the trainer shows a case once more. */
export const seenAgain = (seen: Seen | undefined, now: string): Seen => ({
  count: (seen?.count ?? 0) + 1,
  since: (seen?.since ?? 0) + 1,
  lastAt: now,
  updatedAt: now,
});

export function buildCase(seed: SeedCase, edit: CaseEdit | undefined, seen = NEVER_SEEN): Case {
  return {
    ...seed,
    displayName: edit?.displayName ?? seed.jpermName,
    defaultAlg: defaultAlg(seed),
    myAlg: edit?.myAlg ?? null,
    algs: savedAlgs(seed, edit),
    status: edit?.status ?? DEFAULTS[seed.id]?.status ?? "white",
    notes: edit?.notes ?? "",
    turns: edit?.turns ?? 0,
    seen,
    updatedAt: edit?.updatedAt ?? EPOCH,
  };
}
export const buildCases = (state: AppState): Case[] =>
  SEED.map((s) => buildCase(s, state.cases[s.id], state.seen[s.id]));

export type TimedSolve = Solve & { id: string };

/** Live sessions, and live solves oldest first. Solves whose session is gone move to the default. */
export function buildTimes(state: AppState) {
  const sessions = [
    { id: DEFAULT_SESSION, name: state.sessions[DEFAULT_SESSION]?.name ?? "Session 1" },
    ...Object.entries(state.sessions)
      .filter(([id, s]) => id !== DEFAULT_SESSION && !s.deleted)
      .map(([id, s]) => ({ id, name: s.name }))
      .sort((a, b) => a.id.localeCompare(b.id)), // ids start with their creation time
  ];
  const known = new Set(sessions.map((s) => s.id));
  const solves: TimedSolve[] = Object.entries(state.solves)
    .filter(([, s]) => !s.deleted)
    .map(([id, s]) => ({ ...s, id, sessionId: known.has(s.sessionId) ? s.sessionId : DEFAULT_SESSION }))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));
  return { sessions, solves };
}

/** "OLL 32", "PLL T". */
export const caseName = (c: Case) =>
  c.displayName.startsWith(c.set) ? c.displayName : `${c.set} ${c.displayName}`;

export const activeAlg = (c: Case) => c.myAlg ?? c.defaultAlg;

const newer = <T extends { updatedAt: string }>(a: T, b: T) => (b.updatedAt > a.updatedAt ? b : a);

const editStamp = (e: { updatedAt: string }) => e.updatedAt;

function mergeRecords<T>(a: Record<string, T>, b: Record<string, T>, stamp: (v: T) => string) {
  const out = { ...a };
  for (const [id, v] of Object.entries(b))
    if (!out[id] || stamp(v) > stamp(out[id])) out[id] = v;
  return out;
}
const recordsAhead = <T>(a: Record<string, T>, b: Record<string, T>, stamp: (v: T) => string) =>
  Object.entries(a).some(([id, v]) => stamp(v) > (b[id] ? stamp(b[id]) : ""));

/** Merge per case, session and solve, where the newer one wins. Ties keep `a`. */
export function mergeStates(a: AppState, b: AppState): AppState {
  return {
    version: 1,
    cases: mergeRecords(a.cases, b.cases, editStamp),
    sessions: mergeRecords(a.sessions, b.sessions, editStamp),
    solves: mergeRecords(a.solves, b.solves, solveStamp),
    seen: mergeRecords(a.seen, b.seen, editStamp),
    recordings: mergeRecords(a.recordings, b.recordings, editStamp),
    trainer: a.trainer && b.trainer ? newer(a.trainer, b.trainer) : (a.trainer ?? b.trainer),
  };
}

/** Only the parts of `a` that are newer than `b`, or missing from it. */
export function changesSince(a: AppState, b: AppState): AppState {
  const newerIn = <T>(x: Record<string, T>, y: Record<string, T>, stamp: (v: T) => string) =>
    Object.fromEntries(
      Object.entries(x).filter(([id, v]) => stamp(v) > (y[id] ? stamp(y[id]) : "")),
    );
  return {
    version: 1,
    cases: newerIn(a.cases, b.cases, editStamp),
    sessions: newerIn(a.sessions, b.sessions, editStamp),
    solves: newerIn(a.solves, b.solves, solveStamp),
    seen: newerIn(a.seen, b.seen, editStamp),
    recordings: newerIn(a.recordings, b.recordings, editStamp),
    trainer: (a.trainer?.updatedAt ?? "") > (b.trainer?.updatedAt ?? "") ? a.trainer : null,
  };
}

/** True when `a` holds edits that `b` is missing. */
export function isAhead(a: AppState, b: AppState): boolean {
  return (
    recordsAhead(a.cases, b.cases, editStamp) ||
    recordsAhead(a.sessions, b.sessions, editStamp) ||
    recordsAhead(a.solves, b.solves, solveStamp) ||
    recordsAhead(a.seen, b.seen, editStamp) ||
    recordsAhead(a.recordings, b.recordings, editStamp) ||
    (a.trainer?.updatedAt ?? "") > (b.trainer?.updatedAt ?? "")
  );
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A moment in ms since 1970, with fractions. */
const isClock = (v: unknown): v is number => typeof v === "number" && v > 0 && v < 1e14;

/** Normalizes a timestamp to ISO and caps it at now, so a bad clock cannot pin a value forever. */
function cleanTime(v: unknown): string {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return new Date(Number.isNaN(t) ? 0 : Math.min(t, Date.now())).toISOString();
}

/** True when the saved angle was for JPerm's alg and the default is now another one. */
function staleAngle(id: string, edit: CaseEdit): boolean {
  if (edit.myAlg || edit.updatedAt >= DEFAULTS_SINCE) return false;
  const seed = SEED.find((s) => s.id === id)!;
  return defaultAlg(seed) !== seed.jpermAlg;
}

/** Keeps only known fields of known cases. Throws when the shape is wrong. */
export function parseState(input: unknown): AppState {
  if (!isObject(input) || input.version !== 1 || !isObject(input.cases))
    throw new Error("Not a trainer backup");
  const state = emptyState();
  for (const [id, raw] of Object.entries(input.cases)) {
    if (!SEED_IDS.has(id) || !isObject(raw)) continue;
    const edit: CaseEdit = { updatedAt: cleanTime(raw.updatedAt) };
    if (typeof raw.displayName === "string") edit.displayName = raw.displayName.slice(0, 100);
    if (typeof raw.myAlg === "string") edit.myAlg = raw.myAlg.slice(0, 500);
    if (Array.isArray(raw.algs))
      edit.algs = raw.algs
        .filter((a): a is string => typeof a === "string" && a.trim() !== "")
        .slice(-MAX_ALGS)
        .map((a) => a.slice(0, 500));
    if (STATUSES.includes(raw.status as Status)) edit.status = raw.status as Status;
    if (typeof raw.notes === "string") edit.notes = raw.notes.slice(0, 5000);
    if (typeof raw.turns === "number" && [0, 1, 2, 3].includes(raw.turns) && !staleAngle(id, edit)) edit.turns = raw.turns;
    state.cases[id] = edit;
  }
  // Both are absent in data saved before times existed.
  if (isObject(input.sessions))
    for (const [id, raw] of Object.entries(input.sessions)) {
      if (!validId(id) || !isObject(raw) || typeof raw.name !== "string") continue;
      const session: TimeSession = { name: raw.name.slice(0, 60), updatedAt: cleanTime(raw.updatedAt) };
      if (raw.deleted === true) session.deleted = true;
      state.sessions[id] = session;
    }
  if (isObject(input.solves))
    for (const [id, raw] of Object.entries(input.solves)) {
      if (!validId(id) || !isObject(raw)) continue;
      const { caseId, sessionId, ms } = raw;
      const mode = isMode(raw.mode) ? raw.mode : "drill";
      const ofCase = MODES[mode].set !== undefined;
      // An OLL or PLL time moved from another kind has no case. A trainer time always has one.
      const unknownCase = mode !== "drill" && mode !== "next" && caseId === "";
      if (ofCase && (typeof caseId !== "string" || !(SEED_IDS.has(caseId) || unknownCase))) continue;
      if (typeof sessionId !== "string" || !validId(sessionId)) continue;
      if (typeof ms !== "number" || !(ms >= 0 && ms <= MAX_SOLVE_MS)) continue;
      const solve: Solve = {
        caseId: ofCase ? (caseId as string) : "",
        sessionId,
        ms: Math.round(ms),
        at: cleanTime(raw.at),
      };
      if (mode !== "drill") solve.mode = mode;
      if (typeof raw.scramble === "string" && /^[UDLRFB2' ]{1,200}$/.test(raw.scramble))
        solve.scramble = raw.scramble;
      const { splits } = raw;
      if (
        Array.isArray(splits) &&
        splits.length > 0 &&
        splits.length <= MODES[mode].stages.length &&
        splits.every((t) => typeof t === "number" && t >= 0 && t <= MAX_SOLVE_MS)
      )
        solve.splits = splits.map(Math.round);
      if (typeof raw.recordingId === "string" && validId(raw.recordingId))
        solve.recordingId = raw.recordingId;
      if (isClock(raw.startedAt)) solve.startedAt = raw.startedAt;
      if (mode === "round") {
        const { count } = raw;
        if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > MAX_ROUND_CASES)
          continue;
        solve.count = count;
      }
      if (raw.penalty === "+2" || raw.penalty === "DNF") solve.penalty = raw.penalty;
      if (raw.editedAt !== undefined) solve.editedAt = cleanTime(raw.editedAt);
      if (raw.deleted === true) solve.deleted = true;
      state.solves[id] = solve;
    }
  if (isObject(input.recordings))
    for (const [id, raw] of Object.entries(input.recordings)) {
      if (!validId(id) || !isObject(raw) || !isClock(raw.startedAt)) continue;
      const recording: Recording = {
        startedAt: raw.startedAt,
        view: raw.view === "UB" ? "UB" : "UF",
        beeps: raw.beeps === true,
        updatedAt: cleanTime(raw.updatedAt),
      };
      if (isClock(raw.endedAt)) recording.endedAt = raw.endedAt;
      if (raw.deleted === true) recording.deleted = true;
      state.recordings[id] = recording;
    }
  const tally = (v: unknown) =>
    typeof v === "number" && v >= 0 && v < 1e7 ? Math.floor(v) : 0;
  if (isObject(input.seen))
    for (const [id, raw] of Object.entries(input.seen)) {
      if (!SEED_IDS.has(id) || !isObject(raw)) continue;
      state.seen[id] = {
        count: tally(raw.count),
        since: tally(raw.since),
        lastAt: typeof raw.lastAt === "string" ? cleanTime(raw.lastAt) : null,
        updatedAt: cleanTime(raw.updatedAt),
      };
    }
  if (isObject(input.trainer))
    state.trainer = {
      settings: cleanTrainerSettings(input.trainer.settings),
      updatedAt: cleanTime(input.trainer.updatedAt),
    };
  return state;
}

/**
 * Makes `backup` win for cases and settings, including resetting cases it does not mention.
 * Times are only ever added or brought back, so an old backup cannot wipe newer solves.
 */
export function restoreBackup(current: AppState, backup: AppState, now: string): AppState {
  const cases: AppState["cases"] = {};
  for (const id of Object.keys(current.cases)) cases[id] = { updatedAt: now };
  for (const [id, edit] of Object.entries(backup.cases)) cases[id] = { ...edit, updatedAt: now };
  const sessions = { ...current.sessions };
  for (const [id, s] of Object.entries(backup.sessions)) sessions[id] = { ...s, updatedAt: now };
  const solves = { ...current.solves };
  for (const [id, s] of Object.entries(backup.solves))
    if (!s.deleted) solves[id] = { ...s, editedAt: now };
  return {
    version: 1,
    cases,
    sessions,
    solves,
    seen: mergeRecords(current.seen, backup.seen, editStamp),
    recordings: mergeRecords(current.recordings, backup.recordings, editStamp),
    trainer: backup.trainer ? { ...backup.trainer, updatedAt: now } : current.trainer,
  };
}
