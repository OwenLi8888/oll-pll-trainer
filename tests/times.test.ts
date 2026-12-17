import { describe, expect, it } from "vitest";
import { buildTimes, emptyState, isAhead, mergeStates, parseState, restoreBackup } from "@/lib/state";
import {
  averageOf,
  averages,
  canMove,
  movedTo,
  chartTicks,
  compareValues,
  formatResult,
  formatSolve,
  inspectionPenalty,
  inspectionText,
  meanOf,
  progress,
  resultOf,
  stageStats,
  summarize,
  type Solve,
} from "@/lib/times";

const T1 = "2026-01-01T00:00:00.000Z";
const T2 = "2026-01-02T00:00:00.000Z";
const T3 = "2026-01-03T00:00:00.000Z";
const solve = (patch: Partial<Solve> = {}): Solve => ({
  caseId: "PLL-T",
  sessionId: "default",
  ms: 1000,
  at: T1,
  ...patch,
});
const withSolves = (solves: Record<string, Solve>) => ({ ...emptyState(), solves });
const DNF = Infinity;

describe("statistics", () => {
  it("applies penalties", () => {
    expect(resultOf({ ms: 1000, penalty: "+2" })).toBe(3000);
    expect(resultOf({ ms: 1000, penalty: "DNF" })).toBe(DNF);
  });
  it("drops best and worst, and counts one DNF as worst", () => {
    expect(averageOf([1, 2, 3, 4, 100])).toBe(3);
    expect(averageOf([1, 2, 3, 4, DNF])).toBe(3);
    expect(averageOf([1, 2, 3, DNF, DNF])).toBe(DNF);
    // 5% off each end of 100 solves.
    expect(averageOf(Array.from({ length: 100 }, (_, i) => (i < 5 ? 0 : i >= 95 ? DNF : 7)))).toBe(7);
    expect(meanOf([1, 2, DNF])).toBe(DNF);
  });
  it("summarizes current and best", () => {
    const s = summarize([5, 1, 2, 3, 4, 9]);
    expect(s).toMatchObject({ count: 6, best: 1, worst: 9, last: 9, mean: 4, bestAo5: 3, currentAo5: 3, bestMo3: 2 });
    expect(s.currentMo3).toBeCloseTo(16 / 3);
    expect(summarize([2, DNF, 4])).toMatchObject({ solved: 2, mean: 3, worst: DNF, bestMo3: DNF, bestAo5: null });
    expect(summarize([])).toMatchObject({ count: 0, best: null, mean: null });
    expect(averages([3, 1, 2])[0]).toEqual({ name: "single", current: 2, best: 1 });
  });
  it("marks personal bests and ao5 for the graph", () => {
    const p = progress([3, 2, 5, 2, 1].map((s) => solve({ ms: s * 1000 })));
    expect(p.map((x) => x.best)).toEqual([true, true, false, false, true]);
    expect(p.map((x) => x.ao5 === null)).toEqual([true, true, true, true, false]);
    expect(progress([solve({ penalty: "DNF" })])[0].best).toBe(false);
  });
  it("makes round axis values that cover the data", () => {
    for (const data of [[1000, 5000], [1234], [850, 870], [12000, 95000], [0, 0]]) {
      const t = chartTicks(data);
      expect(t[0]).toBeLessThanOrEqual(Math.min(...data));
      expect(t.at(-1)!).toBeGreaterThanOrEqual(Math.max(...data));
      expect(t.length).toBeGreaterThan(1);
      expect(t.length).toBeLessThan(8);
    }
    expect(chartTicks([1000, 5000])).toEqual([1000, 2000, 3000, 4000, 5000]);
    expect(chartTicks([])).toEqual([]);
  });
  it("works out stages from complete, finished solves", () => {
    const rows = stageStats(
      [
        solve({ splits: [1000, 3000] }),
        solve({ splits: [2000, 4000], penalty: "+2" }),
        solve({ splits: [9000] }),
        solve({ splits: [9000, 9000], penalty: "DNF" }),
        solve(),
      ],
      ["Cross", "First pair"],
    );
    expect(rows.map((r) => [r.name, r.count, r.best, r.mean])).toEqual([
      ["Cross", 2, 1000, 1500],
      ["First pair", 2, 3000, 3500],
    ]);
    expect(rows.map((r) => r.share)).toEqual([0.3, 0.7]);
    expect(stageStats([], ["Cross"])[0]).toMatchObject({ count: 0, best: null, share: null });
  });
  it("counts inspection down and penalizes a late start", () => {
    expect([0, 1, 14001, 14999, 15000].map(inspectionText)).toEqual(["15", "15", "1", "1", "1"]);
    expect([15001, 17000, 17001].map(inspectionText)).toEqual(["+2", "+2", "DNF"]);
    expect([0, 15000, 15001, 17000, 17001].map(inspectionPenalty)).toEqual([undefined, undefined, "+2", "+2", "DNF"]);
  });
  it("formats and sorts", () => {
    expect(formatResult(12345)).toBe("12.34");
    expect(formatResult(62050)).toBe("1:02.05");
    expect([formatResult(DNF), formatResult(null)]).toEqual(["DNF", "-"]);
    expect(formatSolve({ ms: 1000, penalty: "+2" })).toBe("3.00+");
    const sort = (d: boolean) => [null, 2, DNF, 1].sort((a, b) => compareValues(a, b, d));
    expect(sort(false)).toEqual([1, 2, DNF, null]);
    expect(sort(true)).toEqual([DNF, 2, 1, null]);
  });
});

describe("saved times", () => {
  it("merges solves from two devices, and the newest edit wins", () => {
    const a = withSolves({ a1: solve(), b1: solve() });
    const b = withSolves({ b1: solve({ editedAt: T2, deleted: true }), c1: solve({ at: T3 }) });
    for (const m of [mergeStates(a, b), mergeStates(b, a)])
      expect(buildTimes(m).solves.map((s) => s.id)).toEqual(["a1", "c1"]);
    expect(isAhead(b, a)).toBe(true);
    expect(isAhead(a, mergeStates(a, b))).toBe(false);
  });
  it("reads data from before times existed and drops bad solves", () => {
    expect(parseState({ version: 1, cases: {} })).toEqual(emptyState());
    const s = parseState({
      version: 1,
      cases: {},
      sessions: { ok: { name: "x", updatedAt: T1 }, "Bad Id": { name: "x" }, noname: {} },
      solves: {
        ok: solve({ penalty: "+2" }),
        case: solve({ caseId: "nope" }),
        neg: solve({ ms: -1 }),
        nan: solve({ ms: NaN }),
        "bad id": solve(),
      },
    });
    expect(Object.keys(s.sessions)).toEqual(["ok"]);
    expect(s.solves).toEqual({ ok: solve({ penalty: "+2" }) });
  });
  it("keeps modes, scrambles and splits, and drops ones that make no sense", () => {
    const read = (raw: object) =>
      parseState({ version: 1, cases: {}, solves: { a: { ...solve(), ...raw } } }).solves.a;
    const full = { mode: "333", caseId: "", scramble: "R U2 F'", splits: [1, 2, 3, 4] };
    expect(read(full)).toMatchObject(full);
    expect(read({ ...full, caseId: "PLL-T" }).caseId).toBe("");
    expect(read({ mode: "pll", caseId: "nope" })).toBeUndefined();
    expect(read({ mode: "pll", splits: [1] }).splits).toBeUndefined();
    expect(read({ splits: [400, 900] }).splits).toEqual([400, 900]); // recognition and execution
    expect(read({ splits: [1, 2, 3] }).splits).toBeUndefined();
    expect(read({ ...full, splits: [1, 2, 3, 4, 5] }).splits).toBeUndefined();
    expect(read({ ...full, scramble: "<b>" }).scramble).toBeUndefined();
    expect(read({ mode: "toString" })).toEqual(solve());
  });
  it("keeps how many cases a trainer round had, and drops rounds without it", () => {
    const read = (raw: object) =>
      parseState({ version: 1, cases: {}, solves: { a: { ...solve(), ...raw } } }).solves.a;
    expect(read({ mode: "round", count: 21 })).toEqual(solve({ mode: "round", caseId: "", count: 21 }));
    for (const count of [undefined, 0, 2.5, "21", 1001])
      expect(read({ mode: "round", count })).toBeUndefined();
    expect(read({ count: 21 }).count).toBeUndefined(); // only rounds have one
    expect(canMove("round", "333")).toBe(false);
  });
  it("puts solves of a deleted session under the default", () => {
    const state = {
      ...withSolves({ a: solve({ sessionId: "gone" }) }),
      sessions: { gone: { name: "x", updatedAt: T1, deleted: true as const } },
    };
    expect(buildTimes(state).sessions).toHaveLength(1);
    expect(buildTimes(state).solves[0].sessionId).toBe("default");
  });
  it("never loses newer solves to an old backup", () => {
    const current = withSolves({ keep: solve(), back: solve({ deleted: true, editedAt: T2 }) });
    const restored = mergeStates(current, restoreBackup(current, withSolves({ back: solve() }), T3));
    expect(buildTimes(restored).solves.map((s) => s.id).sort()).toEqual(["back", "keep"]);
  });
});

describe("moving solves to another kind", () => {
  it("moves between the kinds the timer times, but not trainer drills", () => {
    expect(canMove("cross", "333")).toBe(true);
    expect(canMove("333", "pair")).toBe(true);
    expect(canMove("cross", "oll")).toBe(true);
    expect(canMove("oll", "pll")).toBe(true);
    expect(canMove("cross", "cross")).toBe(false);
    expect(canMove("cross", "drill")).toBe(false);
    expect(canMove("drill", "oll")).toBe(false);
  });
  it("forgets the case, since no other kind decides it", () => {
    const oll = solve({ caseId: "OLL-21", mode: "oll" });
    expect(movedTo(oll, "pll").caseId).toBe("");
    expect(movedTo(oll, "333").caseId).toBe("");
    // A time moved to OLL keeps its case unknown through a save, but a drill must have one.
    const moved = movedTo(solve({ caseId: "", mode: "cross" }), "oll");
    expect(parseState(withSolves({ a: moved })).solves.a).toMatchObject({ mode: "oll", caseId: "" });
    expect(parseState(withSolves({ a: solve({ caseId: "" }) })).solves.a).toBeUndefined();
  });
  it("keeps the time, penalty and scramble but drops stage times", () => {
    const before = solve({ caseId: "", mode: "pair", ms: 9000, penalty: "+2", scramble: "R U", splits: [2000, 7000] });
    const after = movedTo(before, "333");
    expect(after).toEqual({ caseId: "", sessionId: "default", ms: 9000, penalty: "+2", scramble: "R U", at: T1, mode: "333" });
    expect(before.splits).toEqual([2000, 7000]); // the original is untouched
  });
  it("survives a round trip through saved state", () => {
    const moved = movedTo(solve({ caseId: "", mode: "cross", splits: undefined }), "333");
    expect(parseState(withSolves({ a: moved })).solves.a.mode).toBe("333");
  });
});
