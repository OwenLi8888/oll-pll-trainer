import seedJson from "../../data/seed.json";
import { cleanTrainerSettings, type TrainerSettings } from "./trainer";
import { STATUSES, type Case, type CaseEdit, type SeedCase, type Status } from "./types";

export const SEED = seedJson as SeedCase[];
const SEED_IDS = new Set(SEED.map((c) => c.id));
export const EPOCH = new Date(0).toISOString();

/** Everything the user owns, stored as one JSON document. */
export type AppState = {
  version: 1;
  cases: Record<string, CaseEdit>;
  trainer: { settings: TrainerSettings; updatedAt: string } | null;
};

export const emptyState = (): AppState => ({ version: 1, cases: {}, trainer: null });

export function buildCase(seed: SeedCase, edit: CaseEdit | undefined): Case {
  return {
    ...seed,
    displayName: edit?.displayName ?? seed.jpermName,
    myAlg: edit?.myAlg ?? null,
    status: edit?.status ?? "white",
    notes: edit?.notes ?? "",
    updatedAt: edit?.updatedAt ?? EPOCH,
  };
}
export const buildCases = (state: AppState): Case[] =>
  SEED.map((s) => buildCase(s, state.cases[s.id]));

export const activeAlg = (c: Case) => c.myAlg ?? c.jpermAlg;

const newer = <T extends { updatedAt: string }>(a: T, b: T) => (b.updatedAt > a.updatedAt ? b : a);

/** Per-case merge where the newer updatedAt wins. Ties keep `a`. */
export function mergeStates(a: AppState, b: AppState): AppState {
  const cases = { ...a.cases };
  for (const [id, edit] of Object.entries(b.cases))
    cases[id] = cases[id] ? newer(cases[id], edit) : edit;
  return {
    version: 1,
    cases,
    trainer: a.trainer && b.trainer ? newer(a.trainer, b.trainer) : (a.trainer ?? b.trainer),
  };
}

/** True when `a` holds edits that `b` is missing. */
export function isAhead(a: AppState, b: AppState): boolean {
  return (
    Object.entries(a.cases).some(([id, e]) => e.updatedAt > (b.cases[id]?.updatedAt ?? "")) ||
    (a.trainer?.updatedAt ?? "") > (b.trainer?.updatedAt ?? "")
  );
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Normalizes a timestamp to ISO and caps it at now, so a bad clock cannot pin a value forever. */
function cleanTime(v: unknown): string {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return new Date(Number.isNaN(t) ? 0 : Math.min(t, Date.now())).toISOString();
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
    if (STATUSES.includes(raw.status as Status)) edit.status = raw.status as Status;
    if (typeof raw.notes === "string") edit.notes = raw.notes.slice(0, 5000);
    state.cases[id] = edit;
  }
  if (isObject(input.trainer))
    state.trainer = {
      settings: cleanTrainerSettings(input.trainer.settings),
      updatedAt: cleanTime(input.trainer.updatedAt),
    };
  return state;
}

/** Makes `backup` win over everything in `current`, including resetting cases it does not mention. */
export function restoreBackup(current: AppState, backup: AppState, now: string): AppState {
  const cases: AppState["cases"] = {};
  for (const id of Object.keys(current.cases)) cases[id] = { updatedAt: now };
  for (const [id, edit] of Object.entries(backup.cases)) cases[id] = { ...edit, updatedAt: now };
  return {
    version: 1,
    cases,
    trainer: backup.trainer ? { ...backup.trainer, updatedAt: now } : current.trainer,
  };
}
