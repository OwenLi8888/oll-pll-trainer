/* Reads csTimer's "Export to file" format. */

import { MAX_SOLVE_MS, type Solve, type TimeSession } from "./times";
import type { AppState } from "./state";

export type CsMode = "333" | "cross" | "pair";
export type CsSession = {
  key: string; // "session3"
  name: string;
  solves: CsSolve[];
  skipped: number; // entries that could not be read
};
type CsSolve = Pick<Solve, "ms" | "penalty" | "at" | "scramble">;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** One entry: [[penalty, ms, ...], scramble, comment, unix seconds]. */
function readSolve(raw: unknown, now: number): CsSolve | null {
  if (!Array.isArray(raw) || !Array.isArray(raw[0])) return null;
  const [penalty, ms] = raw[0];
  const seconds = raw[3];
  if (typeof ms !== "number" || !(ms >= 0 && ms <= MAX_SOLVE_MS)) return null;
  if (typeof seconds !== "number" || !(seconds > 0)) return null;
  const at = Math.min(seconds * 1000, now);
  const solve: CsSolve = { ms: Math.round(ms), at: new Date(at).toISOString() };
  if (penalty === -1) solve.penalty = "DNF";
  else if (penalty === 2000) solve.penalty = "+2";
  const scramble = typeof raw[1] === "string" ? raw[1].trim().replace(/\s+/g, " ") : "";
  // Other puzzles and relays have other notation, which is left out.
  if (/^[UDLRFB2' ]{1,200}$/.test(scramble)) solve.scramble = scramble;
  return solve;
}

/** Throws when the file is not a csTimer export. Empty sessions are left out. */
export function parseCsTimer(text: string, now = Date.now()): CsSession[] {
  const data: unknown = JSON.parse(text);
  if (!isObject(data)) throw new Error("Not a csTimer export");
  let names: Record<string, unknown> = {};
  if (isObject(data.properties) && typeof data.properties.sessionData === "string")
    try {
      const parsed: unknown = JSON.parse(data.properties.sessionData);
      if (isObject(parsed)) names = parsed;
    } catch {
      // the numbers will do
    }
  const keys = Object.keys(data).filter((k) => /^session\d{1,4}$/.test(k) && Array.isArray(data[k]));
  if (keys.length === 0) throw new Error("Not a csTimer export");
  return keys
    .map((key) => {
      const number = key.slice("session".length);
      const info = names[number];
      const name = isObject(info) && info.name !== undefined ? String(info.name) : number;
      const entries = data[key] as unknown[];
      const solves = entries.map((e) => readSolve(e, now)).filter((s): s is CsSolve => s !== null);
      return {
        key,
        name: `csTimer ${name}`.slice(0, 60),
        solves,
        skipped: entries.length - solves.length,
      };
    })
    .filter((s) => s.solves.length > 0)
    .sort((a, b) => Number(a.key.slice(7)) - Number(b.key.slice(7)));
}

const sessionId = (s: CsSession) => `cs${s.key.slice("session".length)}`;

/**
 * The new sessions and solves. Ids come from the data, so importing the same file again adds
 * nothing, and a solve deleted here stays deleted.
 */
export function csTimerChanges(
  picked: { session: CsSession; mode: CsMode }[],
  state: AppState,
  now: string,
): { sessions: Record<string, TimeSession>; solves: Record<string, Solve>; repeated: number } {
  const sessions: Record<string, TimeSession> = {};
  const solves: Record<string, Solve> = {};
  let repeated = 0;
  for (const { session, mode } of picked) {
    const id = sessionId(session);
    const existing = state.sessions[id];
    if (!existing || existing.deleted) sessions[id] = { name: session.name, updatedAt: now };
    const seen = new Map<string, number>(); // csTimer only keeps whole seconds
    for (const s of session.solves) {
      const base = `${id}x${Math.floor(Date.parse(s.at) / 1000).toString(36)}x${s.ms.toString(36)}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const solveId = n ? `${base}x${n.toString(36)}` : base;
      if (state.solves[solveId]) repeated++;
      else solves[solveId] = { caseId: "", sessionId: id, mode, ...s };
    }
  }
  return { sessions, solves, repeated };
}
