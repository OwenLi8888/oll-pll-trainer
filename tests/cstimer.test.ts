import { describe, expect, it } from "vitest";
import { csTimerChanges, parseCsTimer } from "@/lib/cstimer";
import { emptyState, mergeStates, parseState } from "@/lib/state";
import { resultOf } from "@/lib/times";

const NOW = Date.parse("2026-01-10T00:00:00.000Z");
const at = 1767225600; // 2026-01-01
const file = JSON.stringify({
  session1: [
    [[0, 14230], "R U R' U'", "", at],
    [[2000, 15000], "F2 D", "note", at + 30],
    [[-1, 9000], "L", "", at + 60],
    [[0, 14230], "R U R' U'", "", at], // the same second and time
    [[0, "x"], "L", "", at],
    "junk",
  ],
  session2: [],
  session10: [[[0, 5000], "(1,0)/ (3,3)", "", at]],
  properties: { sessionData: JSON.stringify({ "1": { name: "11.29 333" }, "10": { name: 10 } }) },
});

describe("csTimer import", () => {
  const sessions = parseCsTimer(file, NOW);
  it("reads sessions, penalties and scrambles", () => {
    expect(sessions.map((s) => [s.name, s.solves.length, s.skipped])).toEqual([
      ["csTimer 11.29 333", 4, 2],
      ["csTimer 10", 1, 0],
    ]);
    const [plain, plus, dnf] = sessions[0].solves;
    expect(plain).toEqual({ ms: 14230, at: "2026-01-01T00:00:00.000Z", scramble: "R U R' U'" });
    expect(resultOf(plus)).toBe(17000);
    expect(resultOf(dnf)).toBe(Infinity);
    expect(sessions[1].solves[0].scramble).toBeUndefined(); // another puzzle
  });
  it("rejects other files", () => {
    for (const bad of ["", "[]", "{}", '{"version":1,"cases":{}}', "null"])
      expect(() => parseCsTimer(bad)).toThrow();
  });
  it("adds everything once, however often it is imported", () => {
    const picked = sessions.map((session) => ({ session, mode: "333" as const }));
    const now = "2026-01-10T00:00:00.000Z";
    const first = csTimerChanges(picked, emptyState(), now);
    expect(Object.keys(first.solves)).toHaveLength(5);
    const state = mergeStates(emptyState(), { ...emptyState(), sessions: first.sessions, solves: first.solves });
    expect(parseState(JSON.parse(JSON.stringify(state)))).toEqual(state); // survives being saved
    const again = csTimerChanges(picked, state, now);
    expect(again).toEqual({ sessions: {}, solves: {}, repeated: 5 });
    // A deleted one stays deleted.
    const id = Object.keys(state.solves)[0];
    state.solves[id] = { ...state.solves[id], deleted: true, editedAt: now };
    expect(csTimerChanges(picked, state, now).solves).toEqual({});
  });
});
