import { describe, expect, it } from "vitest";
import { formByCase, needs, pickCase, weakest } from "@/lib/practice";
import { SEED, buildCases, emptyState, type TimedSolve } from "@/lib/state";
import type { Penalty } from "@/lib/times";
import type { Status } from "@/lib/types";

const NOW = Date.parse("2026-01-31T00:00:00.000Z");
const day = (n: number) => new Date(NOW - n * 86400000).toISOString();
let n = 0;
const solve = (caseId: string, ms: number, at = day(0), penalty?: Penalty): TimedSolve => ({
  id: `s${n++}`,
  caseId,
  sessionId: "default",
  ms,
  at,
  ...(penalty ? { penalty } : {}),
});
const times = (caseId: string, ms: number, count = 5, at = day(0)) =>
  Array.from({ length: count }, () => solve(caseId, ms, at));
const WHITE = Object.fromEntries(SEED.map((c) => [c.id, "white" as Status]));
const withStatus = (statuses: Record<string, Status>) =>
  buildCases({
    ...emptyState(),
    cases: Object.fromEntries(
      Object.entries({ ...WHITE, ...statuses }).map(([id, status]) => [id, { status, updatedAt: day(0) }]),
    ),
  });

describe("smart practice", () => {
  it("orders by status when there are no times", () => {
    const w = needs(withStatus({ "PLL-T": "yellow", "PLL-E": "green" }), [], NOW);
    expect(w.get("PLL-T")!.weight).toBeGreaterThan(w.get("PLL-E")!.weight);
    expect(w.get("PLL-E")!.weight).toBeGreaterThan(w.get("PLL-F")!.weight);
    expect(w.get("PLL-F")!.reason).toBe("new case");
  });
  it("raises slow, failed and neglected cases, and lowers steady ones", () => {
    const cases = withStatus({ "PLL-T": "green", "PLL-E": "green", "PLL-F": "green", "PLL-V": "green" });
    const w = needs(
      cases,
      [
        ...times("PLL-T", 1000),
        ...times("PLL-E", 4000),
        ...times("PLL-F", 1000),
        solve("PLL-F", 1000, day(0), "DNF"),
        ...times("PLL-V", 1000, 5, day(10)),
      ],
      NOW,
    );
    const weight = (id: string) => w.get(id)!.weight;
    for (const id of ["PLL-E", "PLL-F", "PLL-V"]) expect(weight(id)).toBeGreaterThan(weight("PLL-T"));
    expect(w.get("PLL-E")!.reason).toBe("slow: 4.0 s, your PLL average is 1.8 s");
    expect(w.get("PLL-F")!.reason).toBe("1 DNF in the last 6");
    expect(w.get("PLL-V")!.reason).toBe("not timed for 10 days");
  });
  it("looks at recent solves only", () => {
    const form = formByCase([...times("PLL-T", 9000, 20), ...times("PLL-T", 1000, 12)]).get("PLL-T")!;
    expect([form.count, form.mean]).toEqual([32, 1000]);
  });
  it("lists the weakest first, only with evidence", () => {
    const cases = withStatus({ "PLL-F": "yellow" });
    const solves = [
      ...times("PLL-T", 1000),
      ...times("PLL-E", 4000),
      ...times("PLL-V", 2500),
      ...times("PLL-Y", 1000),
      solve("PLL-F", 60000),
    ];
    // F has only one solve, so it is not listed, but its time counts toward the average.
    expect(weakest(cases, solves.slice(0, -1), NOW).map((n) => n.id)).toEqual(["PLL-E", "PLL-V"]);
    expect(weakest(cases, solves.slice(0, -1), NOW, 1)).toHaveLength(1);
    expect(weakest(cases, solves, NOW).map((n) => n.id)).not.toContain("PLL-F");
    expect(weakest(cases, [], NOW)).toEqual([]);
  });
  it("picks by weight and does not repeat", () => {
    const w = needs(withStatus({ "PLL-T": "yellow" }), [], NOW);
    const pool = ["PLL-T", "PLL-E", "PLL-F"];
    const counts: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) {
      const id = pickCase(pool, w, undefined, () => i / 1000)!;
      counts[id] = (counts[id] ?? 0) + 1;
    }
    expect(counts["PLL-T"]).toBeGreaterThan(700);
    expect(counts["PLL-E"]).toBeGreaterThan(0);
    for (let i = 0; i < 50; i++) expect(pickCase(pool, w, "PLL-T")).not.toBe("PLL-T");
    expect(pickCase(["PLL-T"], w, "PLL-T")).toBe("PLL-T");
    expect(pickCase([], w)).toBeUndefined();
  });
});
