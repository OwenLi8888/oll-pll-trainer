import type { AppState } from "./state";

/* The saved state as one flat record, so each piece can be stored and updated by itself. */

const GROUPS = { c: "cases", s: "sessions", t: "solves", n: "seen", r: "recordings" } as const;
const TRAINER = "trainer";

export function toFields(state: AppState): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [prefix, group] of Object.entries(GROUPS))
    for (const [id, value] of Object.entries(state[group])) out[`${prefix}:${id}`] = value;
  if (state.trainer) out[TRAINER] = state.trainer;
  return out;
}

/** The reverse. The result still has to go through parseState. Unknown fields are ignored. */
export function fromFields(fields: Record<string, unknown>): unknown {
  const state: Record<string, Record<string, unknown>> & { trainer?: unknown } = {
    cases: {},
    sessions: {},
    solves: {},
    seen: {},
    recordings: {},
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value == null) continue;
    const group = GROUPS[key.slice(0, key.indexOf(":")) as keyof typeof GROUPS];
    if (key === TRAINER) state.trainer = value as Record<string, unknown>;
    else if (group) state[group][key.slice(key.indexOf(":") + 1)] = value;
  }
  return { version: 1, ...state };
}

export function inChunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
