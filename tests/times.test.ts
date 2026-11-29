import { describe, expect, it } from "vitest";
import { buildTimes, emptyState, isAhead, mergeStates, parseState, restoreBackup } from "@/lib/state";
import {
  averageOf,
  averages,
  compareValues,
  formatResult,
  formatSolve,
  meanOf,
  resultOf,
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
